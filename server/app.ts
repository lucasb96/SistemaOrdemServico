import type { DatabaseSync } from 'node:sqlite';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  can, type CommissionBase, COMMISSION_BASE_LABEL, COMMISSION_BASES, CHECK_RESULT_LABEL, CHECK_RESULTS, type Checklist, checkLabel, checksOf, chooseItems, DEFAULT_CHECKLISTS, DEFAULT_SOURCES, DEFAULT_TEXTS, type Customer, DEFAULT_WARRANTY_TERMS, discountLimit, discountOf, dueCents, hasOptions, MAX_CARD_INSTALLMENTS, type Item, MANUAL_STATUSES, MAX_PHOTOS,
  money, type PartWait, type Permission, PERMISSION_LABEL, PERMISSIONS, DEFAULT_PERMISSIONS, type OrderDetail, type OrderEvent, type OrderList, orderPix, orderTotal, spreadCents, type OrderSummary, type Photo, type PublicOrder, type Role, ROLE_LABEL, ROLES, type Session, type Shop, STAGE_LABEL, STATUS_LABEL, type Status, statusBlock, totalCents, type Unlock, type User, type Verdict,
} from '../shared/domain.ts';
import { DEFAULT_COLOR, isColor } from '../shared/theme.ts';
import { DEFAULT_MESSAGES, MESSAGE_LABEL, MESSAGE_KINDS, type Messages, unknownVariable } from '../shared/messages.ts';
import { normalizePixKey, PIX_KEY_TYPES, pixText } from '../shared/pix.ts';
import { hashPassword, hashRecoveryCode, hashToken, newRecoveryCode, newToken, verifyPassword } from './auth.ts';
import { createAudit, describeChanges, registerAuditRoutes } from './audit.ts';
import type { Backups } from './backup.ts';
import { attendAppointment, registerAppointmentRoutes } from './appointments.ts';
import { registerBenchRoutes } from './bench.ts';
import { registerBillRoutes } from './bills.ts';
import { registerCompanyRoutes } from './companies.ts';
import { registerCommissionRoutes } from './commissions.ts';
import { createCustomers, customerChoice, customerSchema, email } from './customers.ts';
import { transaction } from './db.ts';
import { convertEstimate, registerEstimateRoutes } from './estimates.ts';
import { registerExportRoutes } from './export.ts';
import { registerFollowupRoutes, registerMergeRoute } from './followup.ts';
import { registerGoalRoutes } from './goals.ts';
import { registerIdentityRoutes, registerLogoRoute } from './identity.ts';
import { registerImportRoutes } from './imports.ts';
import { addDays, body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';
import { parseUnlock, registerIntakeRoutes, signaturesOf, unlockSchema } from './intake.ts';
import { openBalances, paidCents, paymentsOf, registerAdminRoutes, registerStaffRoutes, syncStock } from './management.ts';
import { registerInventoryRoutes } from './inventory.ts';
import { registerInsightRoutes } from './insights.ts';
import { requires } from './access.ts';
import { claimsOf, loansOf, outsourcedOf, registerOutsideRoutes } from './outside.ts';
import type { Network } from './network.ts';
import { registerPrivacyRoutes } from './privacy.ts';
import { registerQueueRoute } from './queue.ts';
import { percentText, readSales, yesNo } from './sales.ts';
import { registerSearchRoute } from './search.ts';
import { registerShoppingRoutes, reservations } from './shopping.ts';
import { registerUsedRoutes } from './used.ts';

const COOKIE = 'bancada_session';
const SESSION_DAYS = 14;
const PAGE = 50;
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60_000;

const password = z.string().min(8, 'Use pelo menos 8 caracteres.').max(200);

const deviceFields = {
  deviceType: required(60), brand: text(60).default(''), model: text(100).default(''), serial: text(100).default(''),
  accessories: text(300).default(''), condition: text(500).default(''), reportedIssue: required(1000),
  dueDate: z.iso.date('Data inválida.').nullable().default(null),
};
const checklistSchema = z.record(required(60), z.enum(CHECK_RESULTS)).refine((list) => { const n = Object.keys(list).length; return n > 0 && n <= 30; }, 'A lista de verificação está vazia.');
const newOrderSchema = z.object({ ...deviceFields, checklist: checklistSchema.nullable().default(null), unlock: unlockSchema.default(null), diagnosticFeeCents: cents.optional(),
  technicianId: z.int().nullable().default(null), estimateId: z.int().optional(), appointmentId: z.int().optional(), shelf: text(60).default(''), ...customerChoice })
  .refine((v) => (v.customerId === undefined) !== (v.customer === undefined), 'Escolha um cliente ou cadastre um novo.');
const editOrderSchema = z.object({ ...deviceFields, diagnosis: text(2000).default('') });
const itemsSchema = z.object({
  items: z.array(z.object({
    kind: z.enum(['service', 'part']), description: required(200),
    quantity: z.int().min(1, 'Quantidade inválida.').max(9999), unitCents: cents,
    partId: z.int().nullable().default(null),
    choice: text(60).default(''), optional: z.boolean().default(false), chosen: z.boolean().default(true),
  })).max(100),
});
const accountSchema = z.object({ name: required(120), email, password });
const commission = z.int().min(0, 'Use um percentual de 0 a 100.').max(10_000, 'Use um percentual de 0 a 100.');
const webUrl = (example: string) => z.union([z.literal(''), z.url({ protocol: /^https?$/, error: `Use um endereço completo, como ${example}` })]);
const roleSchema = z.enum(ROLES);
const permissionsSchema = z.array(z.enum(PERMISSIONS)).transform((list) => PERMISSIONS.filter((p) => list.includes(p)));
const shopSchema = z.object({
  name: required(120), phone: text(30), address: text(200), warrantyDays: z.int().min(0).max(3650), terms: text(4000), warrantyTerms: text(4000).optional(),
  publicUrl: webUrl('https://minhaloja.com.br').transform((v) => v.replace(/\/+$/, '')),
  commissionBase: z.enum(COMMISSION_BASES).optional(), debitFeeBps: commission.optional(), creditFeeBps: commission.optional(),
  installmentFees: z.array(commission.nullable()).max(MAX_CARD_INSTALLMENTS - 1).optional(),
  quoteDays: z.int().min(0).max(365).optional(), saleWarrantyDays: z.int().min(0).max(3650).optional(),
  diagnosticFeeCents: cents, pixKeyType: z.enum(PIX_KEY_TYPES), pixKey: text(100), pixCity: text(60),
}).transform(({ pixKeyType, ...v }, ctx) => {
  if (!v.pixKey) return v;
  const pixKey = normalizePixKey(pixKeyType, v.pixKey);
  if (!pixKey) ctx.addIssue({ code: 'custom', path: ['pixKey'], message: 'Esta chave não é válida para o tipo escolhido.' });
  if (!pixText(v.pixCity, 15)) ctx.addIssue({ code: 'custom', path: ['pixCity'], message: 'Informe a cidade, exigida no código Pix.' });
  return { ...v, pixKey: pixKey ?? '' };
});

const messagesSchema = z.object({
  reviewUrl: webUrl('https://g.page/r/sua-loja/review'),
  messages: z.object(Object.fromEntries(MESSAGE_KINDS.map((k) => [k, text(1000).superRefine((v, ctx) => {
    const unknown = unknownVariable(k, v);
    if (unknown) ctx.addIssue({ code: 'custom', message: `${unknown} não funciona neste texto. Confira a lista acima.` });
  })])) as Record<keyof Messages, z.ZodString>),
});

const percent = (bps: number) => `${(bps / 100).toLocaleString('pt-BR')}%`;
const roleName = (role: Role) => ROLE_LABEL[role].toLowerCase();
const permissionNames = (list: string) => (JSON.parse(list) as Permission[]).map((p) => PERMISSION_LABEL[p].toLowerCase()).join(', ') || 'nenhuma';

type Env = { Variables: { user: User } };
const SHOP = `SELECT name, phone, address, warranty_days warrantyDays, terms, public_url publicUrl,
  pix_key pixKey, pix_city pixCity, diagnostic_fee_cents diagnosticFeeCents,
  messages, review_url reviewUrl, commission_base commissionBase,
  debit_fee_bps debitFeeBps, credit_fee_bps creditFeeBps, theme_color themeColor, installment_fees installmentFees, quote_days quoteDays, sale_warranty_days saleWarrantyDays,
  logo_at logo, warranty_terms warrantyTerms, checklists, ready_texts readyTexts, sources FROM shop`;
const USER = 'SELECT u.id, u.name, u.email, u.role, u.active, u.commission_bps commissionBps, u.permissions, u.max_discount_bps maxDiscountBps FROM users u';
const CUSTOMER = 'SELECT id, name, phone, email, document, notes, source, created_at createdAt, erased_at erasedAt, billing_days billingDays FROM customers';
const SUMMARY = `SELECT o.id, o.status, o.device_type deviceType, o.brand, o.model, c.name customerName, c.phone customerPhone,
  o.due_date dueDate, o.created_at createdAt,
  (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id) totalCents, t.name technicianName, o.technician_id technicianId, o.quote_until quoteUntil, o.shelf
  FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN users t ON t.id = o.technician_id`;

export function createApp(db: DatabaseSync, backups?: Backups, network?: Network) {
  const { all, get, run } = queries(db);
  const audit = createAudit(db);

  type UserRow = Omit<User, 'permissions'> & { permissions: string };
  const toUser = (row: UserRow): User => ({ ...row, active: Boolean(row.active), permissions: row.role === 'admin' ? [...PERMISSIONS] : JSON.parse(row.permissions) as Permission[] });
  const customers = createCustomers(db);
  const shop = (): Shop => {
    type Stored = 'messages' | 'installmentFees' | 'checklists' | 'readyTexts' | 'sources';
    const row = get<Omit<Shop, Stored> & Record<Stored, string>>(SHOP)!;
    const list = <T>(stored: string, original: T) => (stored ? JSON.parse(stored) as T : original);
    return { ...row, checklists: list(row.checklists, DEFAULT_CHECKLISTS), readyTexts: { ...DEFAULT_TEXTS, ...list(row.readyTexts, DEFAULT_TEXTS) }, sources: list(row.sources, DEFAULT_SOURCES), installmentFees: JSON.parse(row.installmentFees) as (number | null)[], messages: { ...DEFAULT_MESSAGES, ...JSON.parse(row.messages) as Partial<Messages> } };
  };
  const hasUsers = () => get('SELECT 1 FROM users LIMIT 1') !== undefined;

  const failures = new Map<string, { count: number; until: number }>();
  const dummyHash = hashPassword(newToken());

  function sessionUser(c: Context): User | null {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const row = get<UserRow>(
      `${USER} JOIN sessions s ON s.user_id = u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
      hashToken(token), now());
    return row ? toUser(row) : null;
  }

  function countAttempt(address: string) {
    for (const [key, entry] of failures) if (entry.until < Date.now()) failures.delete(key);
    const attempt = failures.get(address) ?? { count: 0, until: Date.now() + FAILURE_WINDOW };
    if (attempt.count >= MAX_FAILURES) fail(429, 'Muitas tentativas. Aguarde 15 minutos.');
    failures.set(address, { ...attempt, count: attempt.count + 1 });
  }

  function startSession(c: Context, userId: number) {
    const token = newToken();
    run('DELETE FROM sessions WHERE expires_at <= ?', now());
    run('INSERT INTO sessions VALUES (?, ?, ?)', hashToken(token), userId,
      new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString());
    const https = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: https, path: '/', maxAge: SESSION_DAYS * 86_400 });
  }

  const addEvent = (orderId: number, userId: number | null, message: string, isPublic: boolean) =>
    run('INSERT INTO order_events (order_id, user_id, message, public, created_at) VALUES (?, ?, ?, ?, ?)',
      orderId, userId, message, isPublic ? 1 : 0, now());

  const itemsOf = (orderId: number) =>
    all<Item>('SELECT id, kind, description, quantity, unit_cents unitCents, part_id partId, choice, optional, chosen FROM order_items WHERE order_id = ? ORDER BY id', orderId)
      .map((i) => ({ ...i, optional: Boolean(i.optional), chosen: Boolean(i.chosen) }));

  /** Grava o que o cliente escolheu entre as opções e devolve o texto para o histórico. */
  function saveChoice(orderId: number, ids: number[] | undefined) {
    const items = itemsOf(orderId);
    if (!hasOptions(items)) return '';
    const chosen = ids ? chooseItems(items, ids) : items;
    if (typeof chosen === 'string') return fail(400, chosen);
    for (const i of chosen) run('UPDATE order_items SET chosen = ? WHERE id = ?', i.chosen ? 1 : 0, i.id);
    applyDiscount(orderId);
    return `. Escolhido: ${chosen.filter((i) => i.chosen).map((i) => i.description).join(', ')}. Total: ${money(orderTotal({ ...orderRow(orderId), items: chosen }))}`;
  }
  /** Divide o desconto entre os itens que valem. Precisa rodar sempre que os itens, a escolha ou o desconto mudam. */
  function applyDiscount(orderId: number) {
    const items = itemsOf(orderId);
    const chosen = items.filter((i) => i.chosen);
    const parts = spreadCents(discountOf(orderRow(orderId), totalCents(items)), chosen.map((i) => i.quantity * i.unitCents));
    run('UPDATE order_items SET discount_cents = 0 WHERE order_id = ?', orderId);
    for (const [i, item] of chosen.entries()) run('UPDATE order_items SET discount_cents = ? WHERE id = ?', parts[i]!, item.id);
  }
  /** Percentual que o desconto representa, em centésimos. */
  const discountShare = (d: { discountBps: number; discountCents: number }, total: number) => (total ? (discountOf(d, total) * 10_000) / total : 0);
  function checkDiscount(user: User, share: number, before: number) {
    const limit = discountLimit(user);
    if (share > before && share > limit) fail(403, `O desconto é de ${percentText(share)}, e o seu limite é de ${percentText(limit)}. Peça a um administrador.`);
  }
  const reservationsOf = (orderId: number) => reservations(db).filter((r) => r.orderId === orderId).map(({ orderId: _order, ...r }) => r);
  /** Na aprovação, a equipe já fica sabendo o que está separado e o que falta comprar. */
  function noteReservations(orderId: number, userId: number | null) {
    const parts = reservationsOf(orderId);
    const names = (list: string[]) => list.join(', ');
    const held = names(parts.filter((p) => p.covered > 0).map((p) => `${p.covered} × ${p.name}`));
    const missing = names(parts.filter((p) => p.covered < p.needed).map((p) => `${p.needed - p.covered} × ${p.name}`));
    if (held) addEvent(orderId, userId, `Peças separadas no estoque: ${held}`, false);
    if (missing) addEvent(orderId, userId, `Falta comprar: ${missing}`, false);
  }

  const photosOf = (orderId: number) =>
    all<Photo>('SELECT id, stage, created_at createdAt FROM photos WHERE order_id = ? ORDER BY id', orderId);
  /** Sempre busca pela ordem também, para um link nunca abrir foto de outra. */
  const sendPhoto = (c: Context, orderId: number, photoId: number) => {
    const photo = get<{ jpeg: Uint8Array<ArrayBuffer> }>('SELECT jpeg FROM photos WHERE id = ? AND order_id = ?', photoId, orderId)
      ?? fail(404, 'Foto não encontrada.');
    return c.body(photo.jpeg, 200, { 'Content-Type': 'image/jpeg' });
  };

  type OrderRow = Omit<OrderDetail, 'customer' | 'items' | 'events' | 'photos' | 'payments' | 'signatures' | 'warrantyOrders' | 'reservations' | 'outsourced' | 'loans' | 'claims'> & { customerId: number };
  type Raw = { checklist: unknown; checklistOut: unknown; unlock: unknown; partDescription: string; partSupplier: string; partEta: string | null; reportText: string; reportVerdict: Verdict | ''; reportDay: string | null; reportAuthor: string | null };
  const ORDER = `SELECT id, customer_id customerId, token, status, device_type deviceType, brand, model, serial, accessories,
    condition, reported_issue reportedIssue, diagnosis, due_date dueDate, quote_status quoteStatus, quote_version quoteVersion,
    created_at createdAt, delivered_at deliveredAt, technician_id technicianId, warranty_of warrantyOf, warranty_until warrantyUntil,
    diagnostic_fee_cents diagnosticFeeCents, checklist, checklist_out checklistOut, unlock,
    part_description partDescription, part_supplier partSupplier, part_eta partEta, quote_until quoteUntil, discount_bps discountBps, discount_cents discountCents, company_invoice_id invoiceId, shelf,
    report_text reportText, report_verdict reportVerdict, report_day reportDay, (SELECT name FROM users WHERE id = report_user_id) reportAuthor FROM orders`;
  const findOrder = (where: string, arg: string | number): OrderRow | undefined => {
    const found = get<Omit<OrderRow, 'checklist' | 'checklistOut' | 'unlock' | 'partWait' | 'report'> & Raw>(`${ORDER} WHERE ${where} = ?`, arg);
    if (!found) return undefined;
    const { partDescription: description, partSupplier: supplier, partEta: eta, reportText, reportVerdict, reportDay, reportAuthor, ...row } = found;
    const partWait: PartWait | null = row.status === 'waiting_part' ? { description, supplier, eta } : null;
    const parse = (stored: unknown) => (stored ? JSON.parse(String(stored)) as Checklist : null);
    const report = reportDay ? { text: reportText, verdict: reportVerdict, day: reportDay, author: reportAuthor ?? '' } : null;
    return { ...row, partWait, report, checklist: parse(row.checklist), checklistOut: parse(row.checklistOut), unlock: parseUnlock(row.unlock) as Unlock | null };
  };
  const orderRow = (id: number) => findOrder('id', id) ?? fail(404, 'Ordem não encontrada.');

  function orderDetail(id: number): OrderDetail {
    const { customerId, ...order } = orderRow(id);
    const events = all<OrderEvent>(
      `SELECT e.id, e.message, e.public, u.name author, e.created_at createdAt
       FROM order_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.order_id = ? ORDER BY e.id DESC`, id);
    return {
      ...order,
      customer: get<Customer>(`${CUSTOMER} WHERE id = ?`, customerId)!,
      items: itemsOf(id),
      photos: photosOf(id),
      reservations: reservationsOf(id),
      outsourced: outsourcedOf(db, 'x.order_id = ? ORDER BY x.id', id),
      loans: loansOf(db, 'l.order_id = ? ORDER BY l.id', id),
      claims: claimsOf(db, 'k.order_id = ? ORDER BY k.id', id),
      signatures: signaturesOf(db, id),
      payments: paymentsOf(db, id),
      warrantyOrders: all<{ id: number }>('SELECT id FROM orders WHERE warranty_of = ? ORDER BY id', id).map((w) => w.id),
      events: events.map((e) => ({ ...e, public: Boolean(e.public) })),
    };
  }

  const app = new Hono<Env>();
  app.use(secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'],
      frameAncestors: ["'none'"], objectSrc: ["'none'"], baseUri: ["'self'"],
    },
    strictTransportSecurity: false, // responsabilidade do proxy HTTPS
  }));

  const api = new Hono<Env>();
  const isUpload = (c: Context) => c.req.method === 'POST' && /^\/api\/orders\/\d+\/photos\/(in|out)$/.test(c.req.path);
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: () => fail(400, 'Conteúdo muito grande.') });
  const isImport = (c: Context) => c.req.path.startsWith('/api/admin/import/');
  const jsonLimit = limit(256 * 1024);
  const photoLimit = limit(5 * 1024 * 1024);
  api.use((c, next) => (isUpload(c) || isImport(c) ? photoLimit : jsonLimit)(c, next));
  api.use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    // Exigir JSON ou JPEG obriga o navegador a fazer preflight, o que barra CSRF vindo de outros sites.
    const expected = isUpload(c) ? 'image/jpeg' : 'application/json';
    if (c.req.method !== 'GET' && !c.req.header('content-type')?.startsWith(expected)) fail(400, `Envie ${expected}.`);
    await next();
  });

  // ---------- Acesso público ----------
  api.get('/session', (c) => {
    const user = sessionUser(c);
    const session: Session = { needsSetup: !hasUsers(), user, shop: shop(),
      needsRecovery: user?.role === 'admin' && get("SELECT 1 FROM users WHERE id = ? AND recovery_hash = ''", user.id) !== undefined };
    // Visitantes só precisam do nome da loja.
    if (!user) session.shop = { name: session.shop.name, phone: '', address: '', warrantyDays: 0, terms: '', publicUrl: '', pixKey: '', pixCity: '', diagnosticFeeCents: 0,
      messages: DEFAULT_MESSAGES, reviewUrl: '', commissionBase: 'total', debitFeeBps: 0, creditFeeBps: 0, themeColor: session.shop.themeColor, installmentFees: [], quoteDays: 0, saleWarrantyDays: 0,
      logo: '', warrantyTerms: '', checklists: [], readyTexts: { issue: [], condition: [], diagnosis: [], report: [] }, sources: [] };
    return c.json(session);
  });

  api.post('/setup', async (c) => {
    const v = await body(c, accountSchema.extend({ shopName: required(120) }));
    const hash = await hashPassword(v.password);
    const id = transaction(db, () => {
      if (hasUsers()) fail(409, 'O sistema já foi configurado.');
      run('UPDATE shop SET name = ?', v.shopName);
      return Number(run("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')", v.name, v.email, hash).lastInsertRowid);
    });
    startSession(c, id);
    return c.json({ ok: true });
  });

  api.post('/login', async (c) => {
    const v = await body(c, z.object({ email, password: z.string().max(200) }));
    countAttempt(v.email);
    const user = get<{ id: number; hash: string }>('SELECT id, password_hash hash FROM users WHERE email = ? AND active = 1', v.email);
    // Sempre calcula o hash, para o tempo de resposta não revelar se o e-mail existe.
    const valid = await verifyPassword(v.password, user?.hash ?? (await dummyHash));
    if (!user || !valid) return fail(401, 'E-mail ou senha incorretos.');
    failures.delete(v.email);
    startSession(c, user.id);
    return c.json({ ok: true });
  });

  /** O código vale uma vez. A resposta é a mesma para e-mail e código errados. */
  api.post('/recover', async (c) => {
    const v = await body(c, z.object({ email, code: required(60), password }));
    countAttempt(v.email);
    const hash = await hashPassword(v.password);
    const user = transaction(db, () => {
      const found = get<{ id: number }>("SELECT id FROM users WHERE email = ? AND active = 1 AND role = 'admin' AND recovery_hash = ?", v.email, hashRecoveryCode(v.code))
        ?? fail(400, 'E-mail ou código incorretos. O código vale uma vez só.');
      run("UPDATE users SET password_hash = ?, recovery_hash = '' WHERE id = ?", hash, found.id);
      run('DELETE FROM sessions WHERE user_id = ?', found.id);
      return found;
    });
    failures.delete(v.email);
    startSession(c, user.id);
    return c.json({ ok: true });
  });

  api.post('/logout', (c) => {
    const token = getCookie(c, COOKIE);
    if (token) run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  registerLogoRoute(api, db);
  const byToken = (token: string) =>
    findOrder('token', token) ?? fail(404, 'Ordem não encontrada. Confira o link com a loja.');

  api.get('/public/:token', (c) => {
    const o = byToken(c.req.param('token'));
    const store = shop();
    const quoted = o.quoteStatus !== 'none';
    const due = quoted ? dueCents(o, orderTotal({ ...o, items: itemsOf(o.id) })) : 0;
    const paid = paidCents(paymentsOf(db, o.id));
    const result: PublicOrder = {
      id: o.id, status: o.status, device: [o.deviceType, o.brand, o.model].filter(Boolean).join(' '),
      reportedIssue: o.reportedIssue, diagnosis: quoted ? o.diagnosis : '',
      firstName: get<{ name: string }>('SELECT name FROM customers WHERE id = ?', o.customerId)!.name.split(/\s+/)[0]!,
      dueDate: o.dueDate, createdAt: o.createdAt, quoteStatus: o.quoteStatus, quoteVersion: o.quoteVersion, quoteUntil: o.quoteStatus === 'sent' ? o.quoteUntil : null,
      items: quoted ? itemsOf(o.id).map(({ partId: _part, ...item }) => item) : [],
      discountBps: quoted ? o.discountBps : 0, discountCents: quoted ? o.discountCents : 0, dueCents: due, paidCents: paid, warrantyUntil: o.warrantyUntil,
      diagnosticFeeCents: o.diagnosticFeeCents, checklist: o.checklist, checklistOut: o.checklistOut,
      // Antes da resposta ao orçamento ainda não há o que pagar.
      pix: o.quoteStatus === 'sent' ? null : orderPix(store, o.id, due - paid),
      photos: photosOf(o.id),
      events: all('SELECT id, message, created_at createdAt FROM order_events WHERE order_id = ? AND public = 1 ORDER BY id DESC', o.id),
      shop: { name: store.name, phone: store.phone, address: store.address, themeColor: store.themeColor, logo: store.logo },
    };
    return c.json(result);
  });

  api.get('/public/:token/photos/:photo', (c) => sendPhoto(c, byToken(c.req.param('token')).id, idParam(c, 'photo')));

  api.post('/public/:token/decision', async (c) => {
    const v = await body(c, z.object({ decision: z.enum(['approved', 'rejected']), name: required(120), version: z.int(), chosen: z.array(z.int()).max(100).optional() }));
    transaction(db, () => {
      const o = byToken(c.req.param('token'));
      if (o.quoteStatus !== 'sent' || o.quoteVersion !== v.version)
        fail(409, 'Este orçamento mudou ou já foi respondido. Atualize a página.');
      if (o.quoteUntil && o.quoteUntil < localDay()) fail(409, 'Este orçamento venceu. Fale com a loja para renovar.');
      run('UPDATE orders SET quote_status = ?, status = ?, quote_decided_at = ? WHERE id = ?', v.decision, v.decision, now(), o.id);
      const choice = v.decision === 'approved' ? saveChoice(o.id, v.chosen) : '';
      addEvent(o.id, null, `Orçamento ${v.decision === 'approved' ? 'aprovado' : 'recusado'} pelo link por ${v.name}${choice}`, true);
      noteReservations(o.id, null);
    });
    return c.json({ ok: true });
  });

  // ---------- Área da equipe ----------
  api.use(async (c, next) => {
    c.set('user', sessionUser(c) ?? fail(401, 'Entre novamente para continuar.'));
    await next();
  });

  const technicianName = (id: number) =>
    (get<{ name: string }>("SELECT name FROM users WHERE id = ? AND active = 1 AND role <> 'attendant'", id) ?? fail(400, 'Funcionário não encontrado.')).name;
  api.get('/team', (c) => c.json(all("SELECT id, name FROM users WHERE active = 1 AND role <> 'attendant' ORDER BY name COLLATE NOCASE")));

  registerAppointmentRoutes(api, db, technicianName);
  registerBenchRoutes(api, db, { summary: SUMMARY, orderRow, orderDetail, addEvent });
  registerSearchRoute(api, db);
  registerQueueRoute(api, db, SUMMARY);
  registerFollowupRoutes(api, db, { summary: SUMMARY, orderDetail, addEvent });
  api.get('/customers', (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.replace(/\D/g, '');
    return c.json(all<Customer>(
      `${CUSTOMER} WHERE erased_at IS NULL AND (name LIKE ? ESCAPE '\\' OR (? <> '' AND ${digitsOf('phone')} LIKE ?)) ORDER BY name COLLATE NOCASE LIMIT 100`,
      like, digits, `%${digits}%`));
  });
  api.post('/customers', async (c) => {
    const v = await body(c, customerSchema.extend({ samePhone: z.boolean().default(false) }));
    return c.json({ id: customers.resolve({ customer: v, samePhone: v.samePhone }) }, 201);
  });
  api.get('/customers/:id', (c) => {
    const id = idParam(c);
    const customer = get<Customer>(`${CUSTOMER} WHERE id = ?`, id) ?? fail(404, 'Cliente não encontrado.');
    return c.json({ customer, orders: all<OrderSummary>(`${SUMMARY} WHERE c.id = ? ORDER BY o.id DESC`, id), sales: readSales(db, 's.customer_id = ? ORDER BY s.id DESC LIMIT 100', id) });
  });
  api.put('/customers/:id', async (c) => {
    const v = await body(c, customerSchema.extend({ source: text(60).optional() }));
    const { changes } = run('UPDATE customers SET name = ?, phone = ?, email = ?, document = ?, notes = ?, source = COALESCE(?, source) WHERE id = ? AND erased_at IS NULL',
      v.name, v.phone, v.email, v.document, v.notes, v.source ?? null, idParam(c));
    if (!changes) fail(404, 'Cliente não encontrado.');
    return c.json({ ok: true });
  });

  api.get('/orders', (c) => {
    const status = c.req.query('status') ?? 'open';
    const q = c.req.query('q')?.trim() ?? '';
    const offset = Math.max(0, Math.trunc(Number(c.req.query('offset')) || 0));
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (status === 'open') where.push("o.status NOT IN ('delivered', 'canceled')");
    else if (status !== 'all') { where.push('o.status = ?'); args.push(status); }
    const mine = c.req.query('mine') === '1' ? c.var.user.id : null;
    if (mine) { where.push('o.technician_id = ?'); args.push(mine); }
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      const digits = q.replace(/\D/g, '');
      where.push(`(c.name LIKE ? ESCAPE '\\' OR o.brand LIKE ? ESCAPE '\\' OR o.model LIKE ? ESCAPE '\\' OR o.serial LIKE ? ESCAPE '\\' OR o.shelf LIKE ? ESCAPE '\\'
        OR CAST(o.id AS TEXT) = ? OR (length(?) >= 4 AND ${digitsOf('c.phone')} LIKE ?))`);
      args.push(like, like, like, like, like, digits.replace(/^0+/, ''), digits, `%${digits}%`);
    }
    const rows = all<OrderSummary>(
      `${SUMMARY} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.id DESC LIMIT ? OFFSET ?`, ...args, PAGE + 1, offset);
    const counts = all<{ status: Status; n: number }>('SELECT status, COUNT(*) n FROM orders WHERE ? IS NULL OR technician_id = ? GROUP BY status', mine, mine);
    const list: OrderList = {
      orders: rows.slice(0, PAGE), hasMore: rows.length > PAGE,
      counts: Object.fromEntries(counts.map((r) => [r.status, r.n])),
    };
    return c.json(list);
  });

  api.post('/orders', async (c) => {
    const v = await body(c, newOrderSchema);
    const id = transaction(db, () => {
      const customerId = customers.resolve(v)!;
      if (v.technicianId) technicianName(v.technicianId);
      const orderId = Number(run(
        `INSERT INTO orders (customer_id, token, device_type, brand, model, serial, accessories, condition, reported_issue, due_date, technician_id, diagnostic_fee_cents, checklist, unlock, shelf, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        customerId, newToken(16), v.deviceType, v.brand, v.model, v.serial, v.accessories, v.condition, v.reportedIssue, v.dueDate, v.technicianId,
        v.diagnosticFeeCents ?? shop().diagnosticFeeCents, v.checklist ? JSON.stringify(v.checklist) : '', v.unlock ? JSON.stringify(v.unlock) : '', v.shelf, now(),
      ).lastInsertRowid);
      addEvent(orderId, c.var.user.id, 'Aparelho recebido', true);
      if (v.estimateId !== undefined) convertEstimate(db, v.estimateId, orderId);
      if (v.appointmentId !== undefined) attendAppointment(db, v.appointmentId, orderId);
      return orderId;
    });
    return c.json({ id }, 201);
  });

  api.get('/orders/:id', (c) => c.json(orderDetail(idParam(c))));

  api.put('/orders/:id', async (c) => {
    const v = await body(c, editOrderSchema);
    const { id } = orderRow(idParam(c));
    run(`UPDATE orders SET device_type = ?, brand = ?, model = ?, serial = ?, accessories = ?, condition = ?,
      reported_issue = ?, diagnosis = ?, due_date = ? WHERE id = ?`,
      v.deviceType, v.brand, v.model, v.serial, v.accessories, v.condition, v.reportedIssue, v.diagnosis, v.dueDate, id);
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/technician', async (c) => {
    const { technicianId } = await body(c, z.object({ technicianId: z.int().nullable() }));
    const { id } = orderRow(idParam(c));
    const name = technicianId ? technicianName(technicianId) : 'ninguém';
    if (get('SELECT 1 FROM orders WHERE id = ? AND commission_payment_id IS NOT NULL', id)) fail(409, 'A comissão desta ordem já foi paga. Cancele o pagamento em Comissões para trocar o responsável.');
    run('UPDATE orders SET technician_id = ? WHERE id = ?', technicianId, id);
    updateCommission(id);
    addEvent(id, c.var.user.id, `Responsável: ${name}`, false);
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/due', async (c) => {
    const { dueDate } = await body(c, z.object({ dueDate: z.iso.date('Data inválida.').nullable() }));
    const { id, dueDate: before } = orderRow(idParam(c));
    const br = (day: string | null) => day?.split('-').reverse().join('/') ?? 'sem data';
    if (dueDate !== before) {
      run('UPDATE orders SET due_date = ? WHERE id = ?', dueDate, id);
      addEvent(id, c.var.user.id, `Previsão de entrega: de ${br(before)} para ${br(dueDate)}`, false);
    }
    return c.json(orderDetail(id));
  });

  /** A lista fica como foi feita, mesmo que os ajustes mudem depois. Falta de um teste apagaria o resultado dele. */
  function sameChecks(next: Checklist, before: Checklist | null) {
    const missing = checksOf(before).filter((k) => !Object.hasOwn(next, k));
    if (missing.length) fail(400, `Falta o resultado de ${missing.map(checkLabel).join(', ')}.`);
  }
  /** Os mesmos testes da entrada, feitos antes de entregar. */
  api.put('/orders/:id/checklist/out', async (c) => {
    const next = await body(c, checklistSchema);
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      sameChecks(next, o.checklist ?? o.checklistOut);
      if (JSON.stringify(o.checklistOut) === JSON.stringify(next)) return;
      run('UPDATE orders SET checklist_out = ? WHERE id = ?', JSON.stringify(next), id);
      addEvent(id, c.var.user.id, o.checklistOut ? 'Verificação da saída refeita' : 'Verificação da saída registrada', true);
    });
    return c.json(orderDetail(id));
  });
  api.put('/orders/:id/checklist', async (c) => {
    const next = await body(c, checklistSchema);
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      sameChecks(next, o.checklist);
      const label = (list: Checklist | null, k: string) => CHECK_RESULT_LABEL[list?.[k] ?? 'untested'].toLowerCase();
      const changes = checksOf(o.checklist, next).filter((k) => label(o.checklist, k) !== label(next, k));
      if (!changes.length && o.checklist) return;
      run('UPDATE orders SET checklist = ? WHERE id = ?', JSON.stringify(next), id);
      // A verificação serve de prova para os dois lados, então o cliente também vê o que mudou depois.
      addEvent(id, c.var.user.id, o.checklist
        ? `Verificação da entrada alterada. ${changes.map((k) => `${checkLabel(k)}: de ${label(o.checklist, k)} para ${label(next, k)}`).join('; ')}`
        : 'Verificação da entrada registrada', true);
    });
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/fee', async (c) => {
    const { diagnosticFeeCents: fee } = await body(c, z.object({ diagnosticFeeCents: cents }));
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      if (fee === o.diagnosticFeeCents) return;
      if (fee > o.diagnosticFeeCents && o.quoteStatus !== 'none') fail(409, 'O cliente já viu esta taxa com o orçamento. Agora só dá para diminuir.');
      run('UPDATE orders SET diagnostic_fee_cents = ? WHERE id = ?', fee, id);
      addEvent(id, c.var.user.id, `Taxa de diagnóstico alterada de ${money(o.diagnosticFeeCents)} para ${money(fee)}`, false);
    });
    return c.json(orderDetail(id));
  });

  /** A comissão fica gravada na entrega, para uma mudança de percentual não alterar meses anteriores. */
  function updateCommission(id: number) {
    // Depois de paga, a comissão não muda mais, nem se a ordem for reaberta.
    if (get('SELECT 1 FROM orders WHERE id = ? AND commission_payment_id IS NOT NULL', id)) return;
    const o = orderRow(id);
    const bps = o.status === 'delivered' && o.quoteStatus !== 'rejected' && o.technicianId
      ? get<{ bps: number }>('SELECT commission_bps bps FROM users WHERE id = ?', o.technicianId)!.bps : 0;
    const base: CommissionBase = shop().commissionBase;
    const billed = get<{ n: number }>("SELECT COALESCE(SUM(total_cents), 0) n FROM order_lines WHERE order_id = ? AND (? = 'total' OR kind = 'service')", id, base)!.n;
    run('UPDATE orders SET commission_cents = ? WHERE id = ?', Math.round(billed * bps / 10_000), id);
  }

  api.get('/network', async (c) => c.json((await network?.status()) ?? null));

  api.post('/orders/:id/warranty', async (c) => {
    const { reportedIssue } = await body(c, z.object({ reportedIssue: required(1000) }));
    const id = idParam(c);
    const created = transaction(db, () => {
      const o = orderRow(id);
      if (o.status !== 'delivered' || !o.warrantyUntil) fail(409, 'Esta ordem não tem garantia.');
      if (o.warrantyUntil! < localDay()) fail(409, 'A garantia desta ordem já venceu.');
      const newId = Number(run(
        `INSERT INTO orders (customer_id, token, device_type, brand, model, serial, accessories, condition, reported_issue, technician_id, warranty_of, created_at)
         SELECT customer_id, ?, device_type, brand, model, serial, '', '', ?, (SELECT id FROM users WHERE id = technician_id AND active = 1), id, ? FROM orders WHERE id = ?`,
        newToken(16), reportedIssue, now(), id).lastInsertRowid);
      addEvent(newId, c.var.user.id, 'Aparelho recebido em garantia', true);
      addEvent(id, c.var.user.id, `Garantia acionada na ordem ${String(newId).padStart(4, '0')}`, false);
      return newId;
    });
    return c.json({ id: created }, 201);
  });

  const updateStock = (id: number, userId: number) => syncStock(db, orderRow(id), itemsOf(id), userId);

  api.put('/orders/:id/items', async (c) => {
    const v = await body(c, itemsSchema);
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      if (o.quoteStatus !== 'none') fail(409, 'Reabra o orçamento para alterar os itens.');
      const share = discountShare(o, totalCents(itemsOf(id)));
      run('DELETE FROM order_items WHERE order_id = ?', id);
      // Cada grupo tem um item valendo: o indicado pela loja ou, sem indicação, o primeiro.
      const groups = Map.groupBy(v.items.filter((i) => i.choice), (i) => i.choice.toLowerCase());
      for (const [, options] of groups) if (options.length < 2) fail(400, `Adicione outra opção de ${options[0]!.choice}, ou deixe o item como fixo.`);
      for (const item of v.items) {
        const group = groups.get(item.choice.toLowerCase());
        const chosen = group ? (group.find((i) => i.chosen) ?? group[0]) === item : !item.optional || item.chosen;
        // Guarda o custo de agora, para mudanças futuras não alterarem relatórios antigos.
        const cost = item.partId === null ? 0
          : (get<{ cost: number }>('SELECT cost_cents cost FROM parts WHERE id = ?', item.partId) ?? fail(400, 'Peça não encontrada no estoque.')).cost;
        run('INSERT INTO order_items (order_id, kind, description, quantity, unit_cents, part_id, cost_cents, choice, optional, chosen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          id, item.partId === null ? item.kind : 'part', item.description, item.quantity, item.unitCents, item.partId, cost, group?.[0]!.choice ?? '', item.optional && !group ? 1 : 0, chosen ? 1 : 0);
      }
      // Um desconto em reais pesa mais se o total diminui.
      checkDiscount(c.var.user, discountShare(o, totalCents(itemsOf(id))), share);
      applyDiscount(id);
      updateStock(id, c.var.user.id);
    });
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/discount', async (c) => {
    requires(c, 'discount');
    const v = await body(c, z.object({ discountBps: commission.default(0), discountCents: cents.default(0) }).refine((d) => !d.discountBps || !d.discountCents, 'Use percentual ou valor, não os dois.'));
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      if (o.quoteStatus === 'rejected') fail(409, 'O orçamento foi recusado. Reabra o orçamento para dar desconto.');
      const total = totalCents(itemsOf(id));
      if (!total) fail(409, 'Salve antes os itens do orçamento.');
      if (v.discountCents > total) fail(400, 'O desconto não pode passar do total.');
      const [before, after] = [discountOf(o, total), discountOf(v, total)];
      if (o.quoteStatus !== 'none' && after < before) fail(409, 'O cliente já viu o orçamento com este desconto. Agora só dá para aumentar.');
      checkDiscount(c.var.user, discountShare(v, total), discountShare(o, total));
      if (v.discountBps === o.discountBps && v.discountCents === o.discountCents) return;
      run('UPDATE orders SET discount_bps = ?, discount_cents = ?, discount_user_id = ? WHERE id = ?', v.discountBps, v.discountCents, after ? c.var.user.id : null, id);
      applyDiscount(id);
      addEvent(id, c.var.user.id, after ? `Desconto de ${v.discountBps ? `${percentText(v.discountBps)}, ` : ''}${money(after)}` : 'Desconto retirado', false);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/quote', async (c) => {
    const { action, chosen } = await body(c, z.object({ action: z.enum(['send', 'approve', 'reject', 'reopen', 'renew']), chosen: z.array(z.int()).max(100).optional() }));
    const id = idParam(c);
    const userId = c.var.user.id;
    transaction(db, () => {
      const o = orderRow(id);
      if (o.status === 'delivered' || o.status === 'canceled') fail(409, 'Esta ordem já foi encerrada.');
      const { quoteDays } = shop();
      const until = quoteDays ? addDays(localDay(), quoteDays) : null;
      if (action === 'renew') {
        if (o.quoteStatus !== 'sent') fail(409, 'Não há orçamento aguardando resposta.');
        run('UPDATE orders SET quote_until = ? WHERE id = ?', until, id);
        addEvent(id, userId, until ? `Orçamento renovado até ${until.split('-').reverse().join('/')}` : 'Orçamento renovado, sem prazo', true);
      } else if (action === 'send') {
        if (o.quoteStatus !== 'none') fail(409, 'O orçamento já foi enviado.');
        if (!itemsOf(id).length) fail(400, 'Adicione pelo menos um item ao orçamento.');
        run("UPDATE orders SET quote_status = 'sent', quote_version = quote_version + 1, status = 'awaiting_approval', quote_sent_at = ?, quote_until = ? WHERE id = ?", now(), until, id);
        addEvent(id, userId, 'Orçamento disponível para aprovação', true);
      } else if (action === 'reopen') {
        if (o.quoteStatus === 'none') fail(409, 'O orçamento já está aberto.');
        run("UPDATE orders SET quote_status = 'none', quote_decided_at = NULL, quote_until = NULL, status = 'diagnosing' WHERE id = ?", id);
        addEvent(id, userId, 'Orçamento em revisão', true);
      } else {
        if (o.quoteStatus !== 'sent') fail(409, 'Não há orçamento aguardando resposta.');
        const result = action === 'approve' ? 'approved' : 'rejected';
        run('UPDATE orders SET quote_status = ?, status = ?, quote_decided_at = ? WHERE id = ?', result, result, now(), id);
        const choice = action === 'approve' ? saveChoice(id, chosen) : '';
        addEvent(id, userId, `Orçamento ${action === 'approve' ? 'aprovado' : 'recusado'} pelo cliente, registrado pela loja${choice}`, true);
        noteReservations(id, userId);
      }
      updateStock(id, userId);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/status', async (c) => {
    const { status, part } = await body(c, z.object({
      status: z.enum(MANUAL_STATUSES),
      part: z.object({ description: text(200), supplier: text(120), eta: z.iso.date('Data inválida.').nullable() }).optional(),
    }));
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (status === 'waiting_part' && (part || o.status !== status)) {
        const wait = part ?? { description: '', supplier: '', eta: null };
        // Outra peça é outro pedido ao fornecedor.
        run('UPDATE orders SET part_ordered_at = CASE WHEN part_description = ? THEN part_ordered_at END, part_description = ?, part_supplier = ?, part_eta = ? WHERE id = ?', wait.description, wait.description, wait.supplier, wait.eta, id);
      }
      const changed = o.partWait && part && (['description', 'supplier', 'eta'] as const).some((k) => o.partWait![k] !== part[k]);
      const details = part && [part.description, part.supplier && `fornecedor ${part.supplier}`, part.eta && `chega em ${part.eta.split('-').reverse().join('/')}`].filter(Boolean).join(', ');
      const noteDetails = () => { if (status === 'waiting_part' && details) addEvent(id, c.var.user.id, `Peça esperada: ${details}`, false); };
      if (o.status === status) { if (changed) noteDetails(); return; }
      const blocked = statusBlock(o.quoteStatus, status);
      if (blocked) fail(409, blocked);
      if (o.invoiceId) fail(409, `Esta ordem está na fatura ${String(o.invoiceId).padStart(4, '0')}. Cancele a fatura para mudar a situação.`);
      const away = outsourcedOf(db, 'x.order_id = ? AND x.returned_day IS NULL', id)[0];
      if (away && (status === 'ready' || status === 'delivered' || status === 'canceled')) fail(409, `O aparelho ainda está em ${away.provider}. Registre a volta antes.`);
      const { warrantyDays } = shop();
      const covered = status === 'delivered' && o.quoteStatus !== 'rejected' && warrantyDays > 0;
      run('UPDATE orders SET status = ?, delivered_at = ?, warranty_until = ?, quote_status = ? WHERE id = ?',
        status, status === 'delivered' ? now() : null, covered ? addDays(localDay(), warrantyDays) : null, o.quoteStatus === 'sent' ? 'none' : o.quoteStatus, id);
      if (status === 'ready') run('UPDATE orders SET ready_at = ? WHERE id = ?', now(), id);
      // O lugar fica livre para o próximo aparelho.
      if (status === 'delivered') run("UPDATE orders SET shelf = '' WHERE id = ?", id);
      addEvent(id, c.var.user.id, STATUS_LABEL[status], true);
      noteDetails();
      if (o.unlock && (status === 'delivered' || status === 'canceled')) {
        run("UPDATE orders SET unlock = '' WHERE id = ?", id);
        addEvent(id, c.var.user.id, 'Senha do aparelho apagada', false);
      }
      updateStock(id, c.var.user.id);
      updateCommission(id);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/notes', async (c) => {
    const v = await body(c, z.object({ message: required(1000), public: z.boolean() }));
    const { id } = orderRow(idParam(c));
    addEvent(id, c.var.user.id, v.message, v.public);
    return c.json(orderDetail(id));
  });

  const isClosed = (o: OrderRow) => o.status === 'delivered' || o.status === 'canceled';
  api.post('/orders/:id/photos/:stage{in|out}', async (c) => {
    const stage = c.req.param('stage') as Photo['stage'];
    const id = idParam(c);
    const jpeg = new Uint8Array(await c.req.arrayBuffer());
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) fail(400, 'O arquivo não é uma foto JPEG.');
    transaction(db, () => {
      if (stage === 'in' && isClosed(orderRow(id))) fail(409, 'A ordem já foi encerrada. Só é possível adicionar fotos da saída.');
      if (photosOf(id).filter((p) => p.stage === stage).length >= MAX_PHOTOS) fail(409, `O limite é de ${MAX_PHOTOS} fotos por etapa.`);
      db.prepare('INSERT INTO photos (order_id, stage, user_id, created_at, jpeg) VALUES (?, ?, ?, ?, ?)')
        .run(orderRow(id).id, stage, c.var.user.id, now(), jpeg);
    });
    return c.json({ ok: true }, 201);
  });
  api.get('/orders/:id/photos/:photo', (c) => sendPhoto(c, idParam(c), idParam(c, 'photo')));
  api.delete('/orders/:id/photos/:photo', (c) => {
    const id = idParam(c);
    const photoId = idParam(c, 'photo');
    transaction(db, () => {
      if (isClosed(orderRow(id)) && c.var.user.role !== 'admin') fail(403, 'Só administradores excluem fotos de ordens encerradas.');
      const photo = photosOf(id).find((p) => p.id === photoId) ?? fail(404, 'Foto não encontrada.');
      run('DELETE FROM photos WHERE id = ?', photoId);
      addEvent(id, c.var.user.id, `Foto da ${STAGE_LABEL[photo.stage].toLowerCase()} excluída`, false);
    });
    return c.json(orderDetail(id));
  });

  registerStaffRoutes(api, db, { orderRow, orderDetail, itemsOf, summary: SUMMARY, addEvent, audit, shop, customers });
  registerInventoryRoutes(api, db, audit);
  registerShoppingRoutes(api, db);
  registerUsedRoutes(api, db, { audit, customers });
  registerOutsideRoutes(api, db, { orderRow, orderDetail, addEvent, audit });
  registerEstimateRoutes(api, db);
  registerCompanyRoutes(api, db, { audit, shop, addEvent });
  api.get('/balances', (c) => c.json(openBalances(db)));
  registerIntakeRoutes(api, db, { orderRow, orderDetail, addEvent });

  // ---------- Administração ----------
  api.use('/admin/*', async (c, next) => {
    // Reabrir apaga a contagem do dia, então continua só com o administrador.
    const till = c.req.path.startsWith('/api/admin/cash/') && c.req.method !== 'DELETE' && can(c.var.user, 'cash');
    if (c.var.user.role !== 'admin' && !till) fail(403, 'Apenas administradores podem fazer isso.');
    await next();
  });
  const report = registerAdminRoutes(api, db, audit);
  registerBillRoutes(api, db, audit);
  registerCommissionRoutes(api, db, audit);
  registerInsightRoutes(api, db);
  registerGoalRoutes(api, db, report, audit);
  registerImportRoutes(api, db, { audit, customers });
  registerPrivacyRoutes(api, db, { audit, orderDetail });
  registerAuditRoutes(api, db);
  registerIdentityRoutes(api, db, { audit, shop });
  registerMergeRoute(api, db, audit);
  registerExportRoutes(api, db, report, shop);
  api.get('/admin/backup', (c) => c.json(backups?.status() ?? null));
  api.post('/admin/backup', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    await backups.run();
    return c.json(backups.status());
  });
  api.put('/admin/backup/copy', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    const { dir, password: secret } = await body(c, z.object({ dir: text(500), password: z.union([z.literal(''), password]).default('') }));
    await backups.setCopyDir(dir, secret);
    audit(c.var.user.id, 'settings', dir ? `Segunda cópia do backup: ${dir}` : 'Segunda cópia do backup desligada');
    return c.json(backups.status());
  });
  /** Senha da segunda cópia. Vazia, desliga. */
  api.put('/admin/backup/password', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    const v = await body(c, z.object({ password: z.union([z.literal(''), password]) }));
    await backups.setCopyPassword(v.password);
    audit(c.var.user.id, 'settings', v.password ? 'Senha da segunda cópia do backup definida' : 'Senha da segunda cópia do backup retirada');
    return c.json(backups.status());
  });
  api.post('/admin/backup/restore', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    const { source, name, password: secret } = await body(c, z.object({ source: z.enum(['local', 'copy']), name: required(200), password: z.string().max(200).default('') }));
    const { email: address } = c.var.user;
    await backups.restore(source, name, secret);
    // Os dados agora são os da cópia, em que esta pessoa pode ter outro número ou nem existir.
    const author = get<{ id: number }>('SELECT id FROM users WHERE email = ?', address) ?? get<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id");
    if (author) audit(author.id, 'settings', `Cópia restaurada por ${address}: ${name}`);
    return c.json({ ok: true });
  });
  api.put('/admin/shop', async (c) => {
    const v = await body(c, shopSchema);
    const before = shop();
    run(`UPDATE shop SET name = ?, phone = ?, address = ?, warranty_days = ?, terms = ?, public_url = ?, pix_key = ?, pix_city = ?, diagnostic_fee_cents = ?, commission_base = COALESCE(?, commission_base),
      debit_fee_bps = COALESCE(?, debit_fee_bps), credit_fee_bps = COALESCE(?, credit_fee_bps), quote_days = COALESCE(?, quote_days), sale_warranty_days = COALESCE(?, sale_warranty_days), installment_fees = COALESCE(?, installment_fees), warranty_terms = COALESCE(?, warranty_terms)`,
      v.name, v.phone, v.address, v.warrantyDays, v.terms, v.publicUrl, v.pixKey, v.pixCity, v.diagnosticFeeCents, v.commissionBase ?? null, v.debitFeeBps ?? null, v.creditFeeBps ?? null, v.quoteDays ?? null, v.saleWarrantyDays ?? null, v.installmentFees ? JSON.stringify(v.installmentFees) : null, v.warrantyTerms === DEFAULT_WARRANTY_TERMS ? '' : v.warrantyTerms ?? null);
    const changed = describeChanges(before, shop(), {
      name: ['Nome da loja'], phone: ['Telefone'], address: ['Endereço'], warrantyDays: ['Garantia em dias'], publicUrl: ['Endereço na internet'], pixKey: ['Chave Pix'], pixCity: ['Cidade'],
      diagnosticFeeCents: ['Taxa de diagnóstico', money], debitFeeBps: ['Taxa do débito', percent], creditFeeBps: ['Taxa do crédito', percent], quoteDays: ['Validade do orçamento em dias'], saleWarrantyDays: ['Garantia da venda em dias'],
      commissionBase: ['Base da comissão', (b: CommissionBase) => COMMISSION_BASE_LABEL[b].toLowerCase()], terms: ['Condições impressas', (t: string) => (t ? `texto com ${t.length} letras` : 'vazio')], warrantyTerms: ['Termo de garantia', (t: string) => (t ? `texto com ${t.length} letras` : 'texto do sistema')],
    });
    const fees = v.installmentFees?.flatMap((fee, i) => ((before.installmentFees[i] ?? null) === fee ? [] : [`${i + 2}x: ${fee === null ? 'sem taxa própria' : percent(fee)}`])) ?? [];
    const changes = [changed, fees.length && `Taxa do crédito em ${fees.join(', ')}`].filter(Boolean).join('; ');
    if (changes) audit(c.var.user.id, 'settings', changes);
    return c.json(shop());
  });
  api.put('/admin/theme', async (c) => {
    const { color } = await body(c, z.object({ color: z.string().refine(isColor, 'Cor inválida.').default(DEFAULT_COLOR) }));
    run('UPDATE shop SET theme_color = ?', color.toLowerCase());
    return c.json(shop());
  });
  api.put('/admin/messages', async (c) => {
    const v = await body(c, messagesSchema);
    const before = shop();
    // Só guarda o que é diferente, então apagar um texto volta ao original.
    const own = Object.fromEntries(MESSAGE_KINDS.filter((k) => v.messages[k] && v.messages[k] !== DEFAULT_MESSAGES[k]).map((k) => [k, v.messages[k]]));
    run('UPDATE shop SET messages = ?, review_url = ?', JSON.stringify(own), v.reviewUrl);
    const after = shop();
    const changed = [...MESSAGE_KINDS.filter((k) => before.messages[k] !== after.messages[k]).map((k) => MESSAGE_LABEL[k]), ...(before.reviewUrl !== after.reviewUrl ? ['link de avaliação'] : [])];
    if (changed.length) audit(c.var.user.id, 'settings', `Mensagens alteradas: ${changed.join(', ')}`);
    return c.json(shop());
  });
  api.post('/admin/recovery-code', async (c) => {
    const v = await body(c, z.object({ current: z.string().max(200) }));
    const { id } = c.var.user;
    if (!(await verifyPassword(v.current, get<{ hash: string }>('SELECT password_hash hash FROM users WHERE id = ?', id)!.hash))) fail(400, 'A senha atual está incorreta.');
    const code = newRecoveryCode();
    run('UPDATE users SET recovery_hash = ? WHERE id = ?', hashRecoveryCode(code), id);
    audit(id, 'users', 'Novo código de recuperação gerado');
    return c.json({ code }, 201);
  });
  api.put('/admin/network', async (c) => {
    const { enabled } = await body(c, z.object({ enabled: z.boolean() }));
    if (!network) return fail(409, 'A demonstração só funciona neste computador.');
    if ((await network.status()).fixed) fail(409, 'O acesso pela rede foi definido na variável HOST.');
    await network.set(enabled);
    audit(c.var.user.id, 'settings', `Acesso dos celulares ${enabled ? 'ligado' : 'desligado'}`);
    return c.json(await network.status());
  });
  api.get('/admin/users', (c) => c.json(all<UserRow>(`${USER} ORDER BY u.name COLLATE NOCASE`).map(toUser)));
  api.post('/admin/users', async (c) => {
    const v = await body(c, accountSchema.extend({ role: roleSchema, commissionBps: commission.default(0), permissions: permissionsSchema.optional(), maxDiscountBps: commission.default(10_000) }));
    const hash = await hashPassword(v.password);
    if (get('SELECT 1 FROM users WHERE email = ?', v.email)) fail(409, 'Já existe um usuário com esse e-mail.');
    run('INSERT INTO users (name, email, password_hash, role, commission_bps, permissions, max_discount_bps) VALUES (?, ?, ?, ?, ?, ?, ?)', v.name, v.email, hash, v.role, v.commissionBps, JSON.stringify(v.permissions ?? DEFAULT_PERMISSIONS[v.role]), v.maxDiscountBps);
    audit(c.var.user.id, 'users', `${v.name} cadastrado como ${roleName(v.role)}, comissão de ${percent(v.commissionBps)}`);
    return c.json({ ok: true }, 201);
  });
  api.put('/admin/users/:id', async (c) => {
    const v = await body(c, z.object({ name: required(120), email, role: roleSchema, active: z.boolean(), commissionBps: commission.optional(), permissions: permissionsSchema.optional(), maxDiscountBps: commission.optional() }));
    const id = idParam(c);
    // Como ninguém rebaixa a si mesmo, sempre sobra um administrador.
    if (id === c.var.user.id && (!v.active || v.role !== 'admin')) fail(409, 'Você não pode tirar o próprio acesso.');
    if (get('SELECT 1 FROM users WHERE email = ? AND id <> ?', v.email, id)) fail(409, 'Já existe um usuário com esse e-mail.');
    const read = () => get<UserRow>(`${USER} WHERE u.id = ?`, id) ?? fail(404, 'Funcionário não encontrado.');
    const before = read();
    run('UPDATE users SET name = ?, email = ?, role = ?, active = ?, commission_bps = COALESCE(?, commission_bps), permissions = COALESCE(?, permissions), max_discount_bps = COALESCE(?, max_discount_bps) WHERE id = ?',
      v.name, v.email, v.role, v.active ? 1 : 0, v.commissionBps ?? null, v.permissions ? JSON.stringify(v.permissions) : null, v.maxDiscountBps ?? null, id);
    const changed = describeChanges(before, read(), { name: ['Nome'], email: ['E-mail'], role: ['Acesso', roleName], permissions: ['Permissões', permissionNames], active: ['Pode entrar', (v: boolean) => yesNo(Boolean(v))], commissionBps: ['Comissão', percent], maxDiscountBps: ['Desconto máximo', percent] });
    if (changed) audit(c.var.user.id, 'users', `${before.name}: ${changed}`);
    if (!v.active) run('DELETE FROM sessions WHERE user_id = ?', id);
    return c.json({ ok: true });
  });
  api.put('/admin/users/:id/password', async (c) => {
    const v = await body(c, z.object({ password }));
    const id = idParam(c);
    if (id === c.var.user.id) fail(409, 'Troque a sua senha em Ajustes.');
    const { changes } = run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(v.password), id);
    if (!changes) fail(404, 'Funcionário não encontrado.');
    audit(c.var.user.id, 'users', `Senha de ${get<{ name: string }>('SELECT name FROM users WHERE id = ?', id)!.name} redefinida`);
    run('DELETE FROM sessions WHERE user_id = ?', id);
    return c.json({ ok: true });
  });
  api.post('/password', async (c) => {
    const v = await body(c, z.object({ current: z.string().max(200), password }));
    const { id } = c.var.user;
    const { hash } = get<{ hash: string }>('SELECT password_hash hash FROM users WHERE id = ?', id)!;
    if (!(await verifyPassword(v.current, hash))) fail(400, 'A senha atual está incorreta.');
    run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(v.password), id);
    run('DELETE FROM sessions WHERE user_id = ?', id);
    startSession(c, id);
    return c.json({ ok: true });
  });

  api.notFound((c) => c.json({ error: 'Não encontrado.' }, 404));
  app.route('/api', api);
  app.all('/api/*', (c) => c.json({ error: 'Não encontrado.' }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    if (error instanceof z.ZodError) {
      const fields: Record<string, string> = {};
      for (const issue of error.issues) fields[issue.path.join('.')] ??= issue.message;
      return c.json({ error: error.issues[0]?.message ?? 'Dados inválidos.', fields }, 400);
    }
    console.error(error);
    return c.json({ error: 'Erro inesperado. Tente novamente.' }, 500);
  });
  return app;
}

/** Expressão SQL que remove a pontuação usual de telefones. */
function digitsOf(column: string) {
  return [' ', '-', '(', ')', '+', '.'].reduce((sql, char) => `replace(${sql}, '${char}', '')`, column);
}

import type { DatabaseSync } from 'node:sqlite';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  CHECK_LABEL, CHECK_RESULT_LABEL, CHECK_RESULTS, type Checklist, CHECKS, type Customer, dueCents, type Item, MANUAL_STATUSES, MAX_PHOTOS,
  money, type OrderDetail, type OrderEvent, type OrderList, orderPix, type OrderSummary, type Photo, type PublicOrder, type Session, type Shop, STAGE_LABEL, STATUS_LABEL, type Status, statusBlock, totalCents, type Unlock, type User,
} from '../shared/domain.ts';
import { normalizePixKey, PIX_KEY_TYPES, pixText } from '../shared/pix.ts';
import { hashPassword, hashToken, newToken, verifyPassword } from './auth.ts';
import type { Backups } from './backup.ts';
import { transaction } from './db.ts';
import { addDays, body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';
import { parseUnlock, registerIntakeRoutes, signaturesOf, unlockSchema } from './intake.ts';
import { paidCents, paymentsOf, registerAdminRoutes, registerStaffRoutes, syncStock } from './management.ts';
import type { Network } from './network.ts';

const COOKIE = 'bancada_session';
const SESSION_DAYS = 14;
const PAGE = 50;
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60_000;

const email = z.string().trim().toLowerCase().max(200).pipe(z.email('E-mail inválido.'));
const password = z.string().min(8, 'Use pelo menos 8 caracteres.').max(200);

const customerSchema = z.object({
  name: required(120),
  phone: text(30).refine((v) => { const n = v.replace(/\D/g, '').length; return n >= 10 && n <= 13; }, 'Informe o telefone com DDD.'),
  email: z.union([z.literal(''), email]).default(''),
  document: text(30).default(''),
  notes: text(1000).default(''),
});
const deviceFields = {
  deviceType: required(60), brand: text(60).default(''), model: text(100).default(''), serial: text(100).default(''),
  accessories: text(300).default(''), condition: text(500).default(''), reportedIssue: required(1000),
  dueDate: z.iso.date('Data inválida.').nullable().default(null),
};
const checkResult = z.enum(CHECK_RESULTS);
const checklistSchema = z.object({ screen: checkResult, camera: checkResult, sound: checkResult, buttons: checkResult, charging: checkResult });
const newOrderSchema = z.object({ ...deviceFields, checklist: checklistSchema.nullable().default(null), unlock: unlockSchema.default(null), diagnosticFeeCents: cents.optional(),
  technicianId: z.int().nullable().default(null), customerId: z.int().optional(), customer: customerSchema.optional() })
  .refine((v) => (v.customerId === undefined) !== (v.customer === undefined), 'Escolha um cliente ou cadastre um novo.');
const editOrderSchema = z.object({ ...deviceFields, diagnosis: text(2000).default('') });
const itemsSchema = z.object({
  items: z.array(z.object({
    kind: z.enum(['service', 'part']), description: required(200),
    quantity: z.int().min(1, 'Quantidade inválida.').max(9999), unitCents: cents,
    partId: z.int().nullable().default(null),
  })).max(100),
});
const accountSchema = z.object({ name: required(120), email, password });
const roleSchema = z.enum(['admin', 'technician']);
const shopSchema = z.object({
  name: required(120), phone: text(30), address: text(200), warrantyDays: z.int().min(0).max(3650), terms: text(4000),
  publicUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Use um endereço completo, como https://minhaloja.com.br' })])
    .transform((v) => v.replace(/\/+$/, '')),
  diagnosticFeeCents: cents, pixKeyType: z.enum(PIX_KEY_TYPES), pixKey: text(100), pixCity: text(60),
}).transform(({ pixKeyType, ...v }, ctx) => {
  if (!v.pixKey) return v;
  const pixKey = normalizePixKey(pixKeyType, v.pixKey);
  if (!pixKey) ctx.addIssue({ code: 'custom', path: ['pixKey'], message: 'Esta chave não é válida para o tipo escolhido.' });
  if (!pixText(v.pixCity, 15)) ctx.addIssue({ code: 'custom', path: ['pixCity'], message: 'Informe a cidade, exigida no código Pix.' });
  return { ...v, pixKey: pixKey ?? '' };
});

type Env = { Variables: { user: User } };
const SHOP = `SELECT name, phone, address, warranty_days warrantyDays, terms, public_url publicUrl,
  pix_key pixKey, pix_city pixCity, diagnostic_fee_cents diagnosticFeeCents FROM shop`;
const USER = 'SELECT u.id, u.name, u.email, u.role, u.active FROM users u';
const CUSTOMER = 'SELECT id, name, phone, email, document, notes, created_at createdAt FROM customers';
const SUMMARY = `SELECT o.id, o.status, o.device_type deviceType, o.brand, o.model, c.name customerName, c.phone customerPhone,
  o.due_date dueDate, o.created_at createdAt,
  (SELECT COALESCE(SUM(quantity * unit_cents), 0) FROM order_items WHERE order_id = o.id) totalCents, t.name technicianName
  FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN users t ON t.id = o.technician_id`;

export function createApp(db: DatabaseSync, backups?: Backups, network?: Network) {
  const { all, get, run } = queries(db);

  const toUser = (row: User): User => ({ ...row, active: Boolean(row.active) });
  const shop = () => get<Shop>(SHOP)!;
  const hasUsers = () => get('SELECT 1 FROM users LIMIT 1') !== undefined;

  const failures = new Map<string, { count: number; until: number }>();
  const dummyHash = hashPassword(newToken());

  function sessionUser(c: Context): User | null {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const row = get<User>(
      `${USER} JOIN sessions s ON s.user_id = u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
      hashToken(token), now());
    return row ? toUser(row) : null;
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
    all<Item>('SELECT kind, description, quantity, unit_cents unitCents, part_id partId FROM order_items WHERE order_id = ? ORDER BY id', orderId);

  const photosOf = (orderId: number) =>
    all<Photo>('SELECT id, stage, created_at createdAt FROM photos WHERE order_id = ? ORDER BY id', orderId);
  /** Sempre busca pela ordem também, para um link nunca abrir foto de outra. */
  const sendPhoto = (c: Context, orderId: number, photoId: number) => {
    const photo = get<{ jpeg: Uint8Array<ArrayBuffer> }>('SELECT jpeg FROM photos WHERE id = ? AND order_id = ?', photoId, orderId)
      ?? fail(404, 'Foto não encontrada.');
    return c.body(photo.jpeg, 200, { 'Content-Type': 'image/jpeg' });
  };

  type OrderRow = Omit<OrderDetail, 'customer' | 'items' | 'events' | 'photos' | 'payments' | 'signatures' | 'warrantyOrders'> & { customerId: number };
  const ORDER = `SELECT id, customer_id customerId, token, status, device_type deviceType, brand, model, serial, accessories,
    condition, reported_issue reportedIssue, diagnosis, due_date dueDate, quote_status quoteStatus, quote_version quoteVersion,
    created_at createdAt, delivered_at deliveredAt, technician_id technicianId, warranty_of warrantyOf, warranty_until warrantyUntil,
    diagnostic_fee_cents diagnosticFeeCents, checklist, unlock FROM orders`;
  const findOrder = (where: string, arg: string | number): OrderRow | undefined => {
    const row = get<Omit<OrderRow, 'checklist' | 'unlock'> & { checklist: unknown; unlock: unknown }>(`${ORDER} WHERE ${where} = ?`, arg);
    return row && { ...row, checklist: row.checklist ? JSON.parse(String(row.checklist)) as Checklist : null, unlock: parseUnlock(row.unlock) as Unlock | null };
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
      signatures: signaturesOf(db, id),
      payments: paymentsOf(db, id),
      warrantyOrders: all<{ id: number }>('SELECT id FROM orders WHERE warranty_of = ? ORDER BY id', id).map((w) => w.id),
      events: events.map((e) => ({ ...e, public: Boolean(e.public) })),
    };
  }

  const insertCustomer = (v: z.infer<typeof customerSchema>) =>
    Number(run('INSERT INTO customers (name, phone, email, document, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      v.name, v.phone, v.email, v.document, v.notes, now()).lastInsertRowid);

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
  const jsonLimit = limit(256 * 1024);
  const photoLimit = limit(5 * 1024 * 1024);
  api.use((c, next) => (isUpload(c) ? photoLimit : jsonLimit)(c, next));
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
    const session: Session = { needsSetup: !hasUsers(), user, shop: shop() };
    // Visitantes só precisam do nome da loja.
    if (!user) session.shop = { name: session.shop.name, phone: '', address: '', warrantyDays: 0, terms: '', publicUrl: '', pixKey: '', pixCity: '', diagnosticFeeCents: 0 };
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
    for (const [key, entry] of failures) if (entry.until < Date.now()) failures.delete(key);
    const attempt = failures.get(v.email) ?? { count: 0, until: Date.now() + FAILURE_WINDOW };
    if (attempt.count >= MAX_FAILURES) fail(429, 'Muitas tentativas. Aguarde 15 minutos.');
    failures.set(v.email, { ...attempt, count: attempt.count + 1 });
    const user = get<{ id: number; hash: string }>('SELECT id, password_hash hash FROM users WHERE email = ? AND active = 1', v.email);
    // Sempre calcula o hash, para o tempo de resposta não revelar se o e-mail existe.
    const valid = await verifyPassword(v.password, user?.hash ?? (await dummyHash));
    if (!user || !valid) return fail(401, 'E-mail ou senha incorretos.');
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

  const byToken = (token: string) =>
    findOrder('token', token) ?? fail(404, 'Ordem não encontrada. Confira o link com a loja.');

  api.get('/public/:token', (c) => {
    const o = byToken(c.req.param('token'));
    const store = shop();
    const quoted = o.quoteStatus !== 'none';
    const due = quoted ? dueCents(o, totalCents(itemsOf(o.id))) : 0;
    const paid = paidCents(paymentsOf(db, o.id));
    const result: PublicOrder = {
      id: o.id, status: o.status, device: [o.deviceType, o.brand, o.model].filter(Boolean).join(' '),
      reportedIssue: o.reportedIssue, diagnosis: quoted ? o.diagnosis : '',
      firstName: get<{ name: string }>('SELECT name FROM customers WHERE id = ?', o.customerId)!.name.split(/\s+/)[0]!,
      dueDate: o.dueDate, createdAt: o.createdAt, quoteStatus: o.quoteStatus, quoteVersion: o.quoteVersion,
      items: quoted ? itemsOf(o.id).map(({ partId: _part, ...item }) => item) : [],
      dueCents: due, paidCents: paid, warrantyUntil: o.warrantyUntil,
      diagnosticFeeCents: o.diagnosticFeeCents, checklist: o.checklist,
      // Antes da resposta ao orçamento ainda não há o que pagar.
      pix: o.quoteStatus === 'sent' ? null : orderPix(store, o.id, due - paid),
      photos: photosOf(o.id),
      events: all('SELECT id, message, created_at createdAt FROM order_events WHERE order_id = ? AND public = 1 ORDER BY id DESC', o.id),
      shop: { name: store.name, phone: store.phone, address: store.address },
    };
    return c.json(result);
  });

  api.get('/public/:token/photos/:photo', (c) => sendPhoto(c, byToken(c.req.param('token')).id, idParam(c, 'photo')));

  api.post('/public/:token/decision', async (c) => {
    const v = await body(c, z.object({ decision: z.enum(['approved', 'rejected']), name: required(120), version: z.int() }));
    transaction(db, () => {
      const o = byToken(c.req.param('token'));
      if (o.quoteStatus !== 'sent' || o.quoteVersion !== v.version)
        fail(409, 'Este orçamento mudou ou já foi respondido. Atualize a página.');
      run('UPDATE orders SET quote_status = ?, status = ?, quote_decided_at = ? WHERE id = ?', v.decision, v.decision, now(), o.id);
      addEvent(o.id, null, `Orçamento ${v.decision === 'approved' ? 'aprovado' : 'recusado'} pelo link por ${v.name}`, true);
    });
    return c.json({ ok: true });
  });

  // ---------- Área da equipe ----------
  api.use(async (c, next) => {
    c.set('user', sessionUser(c) ?? fail(401, 'Entre novamente para continuar.'));
    await next();
  });

  const technicianName = (id: number) =>
    (get<{ name: string }>('SELECT name FROM users WHERE id = ? AND active = 1', id) ?? fail(400, 'Funcionário não encontrado.')).name;
  api.get('/team', (c) => c.json(all('SELECT id, name FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE')));

  api.get('/customers', (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.replace(/\D/g, '');
    return c.json(all<Customer>(
      `${CUSTOMER} WHERE name LIKE ? ESCAPE '\\' OR (? <> '' AND ${digitsOf('phone')} LIKE ?) ORDER BY name COLLATE NOCASE LIMIT 100`,
      like, digits, `%${digits}%`));
  });
  api.post('/customers', async (c) => {
    const v = await body(c, customerSchema);
    return c.json({ id: insertCustomer(v) }, 201);
  });
  api.get('/customers/:id', (c) => {
    const id = idParam(c);
    const customer = get<Customer>(`${CUSTOMER} WHERE id = ?`, id) ?? fail(404, 'Cliente não encontrado.');
    return c.json({ customer, orders: all<OrderSummary>(`${SUMMARY} WHERE c.id = ? ORDER BY o.id DESC`, id) });
  });
  api.put('/customers/:id', async (c) => {
    const v = await body(c, customerSchema);
    const { changes } = run('UPDATE customers SET name = ?, phone = ?, email = ?, document = ?, notes = ? WHERE id = ?',
      v.name, v.phone, v.email, v.document, v.notes, idParam(c));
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
      where.push(`(c.name LIKE ? ESCAPE '\\' OR o.brand LIKE ? ESCAPE '\\' OR o.model LIKE ? ESCAPE '\\' OR o.serial LIKE ? ESCAPE '\\'
        OR CAST(o.id AS TEXT) = ? OR (length(?) >= 4 AND ${digitsOf('c.phone')} LIKE ?))`);
      args.push(like, like, like, like, digits.replace(/^0+/, ''), digits, `%${digits}%`);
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
      const customerId = v.customer ? insertCustomer(v.customer) : v.customerId!;
      if (!get('SELECT 1 FROM customers WHERE id = ?', customerId)) fail(400, 'Cliente não encontrado.');
      if (v.technicianId) technicianName(v.technicianId);
      const orderId = Number(run(
        `INSERT INTO orders (customer_id, token, device_type, brand, model, serial, accessories, condition, reported_issue, due_date, technician_id, diagnostic_fee_cents, checklist, unlock, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        customerId, newToken(16), v.deviceType, v.brand, v.model, v.serial, v.accessories, v.condition, v.reportedIssue, v.dueDate, v.technicianId,
        v.diagnosticFeeCents ?? shop().diagnosticFeeCents, v.checklist ? JSON.stringify(v.checklist) : '', v.unlock ? JSON.stringify(v.unlock) : '', now(),
      ).lastInsertRowid);
      addEvent(orderId, c.var.user.id, 'Aparelho recebido', true);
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
    run('UPDATE orders SET technician_id = ? WHERE id = ?', technicianId, id);
    addEvent(id, c.var.user.id, `Responsável: ${name}`, false);
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/checklist', async (c) => {
    const next = await body(c, checklistSchema);
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (isClosed(o)) fail(409, 'Esta ordem já foi encerrada.');
      const label = (list: Checklist | null, k: keyof Checklist) => CHECK_RESULT_LABEL[list?.[k] ?? 'untested'].toLowerCase();
      const changes = CHECKS.filter((k) => label(o.checklist, k) !== label(next, k));
      if (!changes.length && o.checklist) return;
      run('UPDATE orders SET checklist = ? WHERE id = ?', JSON.stringify(next), id);
      // A verificação serve de prova para os dois lados, então o cliente também vê o que mudou depois.
      addEvent(id, c.var.user.id, o.checklist
        ? `Verificação da entrada alterada. ${changes.map((k) => `${CHECK_LABEL[k]}: de ${label(o.checklist, k)} para ${label(next, k)}`).join('; ')}`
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
      run('DELETE FROM order_items WHERE order_id = ?', id);
      for (const item of v.items) {
        // Guarda o custo de agora, para mudanças futuras não alterarem relatórios antigos.
        const cost = item.partId === null ? 0
          : (get<{ cost: number }>('SELECT cost_cents cost FROM parts WHERE id = ?', item.partId) ?? fail(400, 'Peça não encontrada no estoque.')).cost;
        run('INSERT INTO order_items (order_id, kind, description, quantity, unit_cents, part_id, cost_cents) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id, item.partId === null ? item.kind : 'part', item.description, item.quantity, item.unitCents, item.partId, cost);
      }
      updateStock(id, c.var.user.id);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/quote', async (c) => {
    const { action } = await body(c, z.object({ action: z.enum(['send', 'approve', 'reject', 'reopen']) }));
    const id = idParam(c);
    const userId = c.var.user.id;
    transaction(db, () => {
      const o = orderRow(id);
      if (o.status === 'delivered' || o.status === 'canceled') fail(409, 'Esta ordem já foi encerrada.');
      if (action === 'send') {
        if (o.quoteStatus !== 'none') fail(409, 'O orçamento já foi enviado.');
        if (!itemsOf(id).length) fail(400, 'Adicione pelo menos um item ao orçamento.');
        run("UPDATE orders SET quote_status = 'sent', quote_version = quote_version + 1, status = 'awaiting_approval', quote_sent_at = ? WHERE id = ?", now(), id);
        addEvent(id, userId, 'Orçamento disponível para aprovação', true);
      } else if (action === 'reopen') {
        if (o.quoteStatus === 'none') fail(409, 'O orçamento já está aberto.');
        run("UPDATE orders SET quote_status = 'none', quote_decided_at = NULL, status = 'diagnosing' WHERE id = ?", id);
        addEvent(id, userId, 'Orçamento em revisão', true);
      } else {
        if (o.quoteStatus !== 'sent') fail(409, 'Não há orçamento aguardando resposta.');
        const result = action === 'approve' ? 'approved' : 'rejected';
        run('UPDATE orders SET quote_status = ?, status = ?, quote_decided_at = ? WHERE id = ?', result, result, now(), id);
        addEvent(id, userId, `Orçamento ${action === 'approve' ? 'aprovado' : 'recusado'} pelo cliente, registrado pela loja`, true);
      }
      updateStock(id, userId);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/status', async (c) => {
    const { status } = await body(c, z.object({ status: z.enum(MANUAL_STATUSES) }));
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (o.status === status) return;
      const blocked = statusBlock(o.quoteStatus, status);
      if (blocked) fail(409, blocked);
      const { warrantyDays } = shop();
      const covered = status === 'delivered' && o.quoteStatus !== 'rejected' && warrantyDays > 0;
      run('UPDATE orders SET status = ?, delivered_at = ?, warranty_until = ?, quote_status = ? WHERE id = ?',
        status, status === 'delivered' ? now() : null, covered ? addDays(localDay(), warrantyDays) : null, o.quoteStatus === 'sent' ? 'none' : o.quoteStatus, id);
      if (status === 'ready') run('UPDATE orders SET ready_at = ? WHERE id = ?', now(), id);
      addEvent(id, c.var.user.id, STATUS_LABEL[status], true);
      if (o.unlock && (status === 'delivered' || status === 'canceled')) {
        run("UPDATE orders SET unlock = '' WHERE id = ?", id);
        addEvent(id, c.var.user.id, 'Senha do aparelho apagada', false);
      }
      updateStock(id, c.var.user.id);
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

  registerStaffRoutes(api, db, { orderRow, orderDetail, itemsOf, summary: SUMMARY, addEvent });
  registerIntakeRoutes(api, db, { orderRow, orderDetail, addEvent });

  // ---------- Administração ----------
  api.use('/admin/*', async (c, next) => {
    if (c.var.user.role !== 'admin') fail(403, 'Apenas administradores podem fazer isso.');
    await next();
  });
  registerAdminRoutes(api, db);
  api.get('/admin/backup', (c) => c.json(backups?.status() ?? null));
  api.post('/admin/backup', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    await backups.run();
    return c.json(backups.status());
  });
  api.put('/admin/backup/copy', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    const { dir } = await body(c, z.object({ dir: text(500) }));
    await backups.setCopyDir(dir);
    return c.json(backups.status());
  });
  api.post('/admin/backup/restore', async (c) => {
    if (!backups) return fail(409, 'O backup não está ativo na demonstração.');
    const { source, name } = await body(c, z.object({ source: z.enum(['local', 'copy']), name: required(200) }));
    await backups.restore(source, name);
    return c.json({ ok: true });
  });
  api.put('/admin/shop', async (c) => {
    const v = await body(c, shopSchema);
    run('UPDATE shop SET name = ?, phone = ?, address = ?, warranty_days = ?, terms = ?, public_url = ?, pix_key = ?, pix_city = ?, diagnostic_fee_cents = ?',
      v.name, v.phone, v.address, v.warrantyDays, v.terms, v.publicUrl, v.pixKey, v.pixCity, v.diagnosticFeeCents);
    return c.json(shop());
  });
  api.put('/admin/network', async (c) => {
    const { enabled } = await body(c, z.object({ enabled: z.boolean() }));
    if (!network) return fail(409, 'A demonstração só funciona neste computador.');
    if ((await network.status()).fixed) fail(409, 'O acesso pela rede foi definido na variável HOST.');
    await network.set(enabled);
    return c.json(await network.status());
  });
  api.get('/admin/users', (c) => c.json(all<User>(`${USER} ORDER BY u.name COLLATE NOCASE`).map(toUser)));
  api.post('/admin/users', async (c) => {
    const v = await body(c, accountSchema.extend({ role: roleSchema }));
    const hash = await hashPassword(v.password);
    if (get('SELECT 1 FROM users WHERE email = ?', v.email)) fail(409, 'Já existe um usuário com esse e-mail.');
    run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', v.name, v.email, hash, v.role);
    return c.json({ ok: true }, 201);
  });
  api.put('/admin/users/:id', async (c) => {
    const v = await body(c, z.object({ name: required(120), email, role: roleSchema, active: z.boolean() }));
    const id = idParam(c);
    // Como ninguém rebaixa a si mesmo, sempre sobra um administrador.
    if (id === c.var.user.id && (!v.active || v.role !== 'admin')) fail(409, 'Você não pode tirar o próprio acesso.');
    if (get('SELECT 1 FROM users WHERE email = ? AND id <> ?', v.email, id)) fail(409, 'Já existe um usuário com esse e-mail.');
    const { changes } = run('UPDATE users SET name = ?, email = ?, role = ?, active = ? WHERE id = ?', v.name, v.email, v.role, v.active ? 1 : 0, id);
    if (!changes) fail(404, 'Funcionário não encontrado.');
    if (!v.active) run('DELETE FROM sessions WHERE user_id = ?', id);
    return c.json({ ok: true });
  });
  api.put('/admin/users/:id/password', async (c) => {
    const v = await body(c, z.object({ password }));
    const id = idParam(c);
    if (id === c.var.user.id) fail(409, 'Troque a sua senha em Ajustes.');
    const { changes } = run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(v.password), id);
    if (!changes) fail(404, 'Funcionário não encontrado.');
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

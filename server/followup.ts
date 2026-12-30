/** Clientes repetidos, histórico do aparelho e aparelhos que ninguém buscou. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type Agenda, type Customer, type DeviceVisit, FORGOTTEN_DAYS, type ForgottenOrder, type OrderDetail, type OrderSummary, phoneKey, type User } from '../shared/domain.ts';
import { MESSAGE_KINDS, MESSAGE_LABEL } from '../shared/messages.ts';
import { appointmentsOf } from './appointments.ts';
import type { Audit } from './audit.ts';
import { transaction } from './db.ts';
import { addDays, body, dayStart, fail, idParam, localDay, now, queries } from './http.ts';

type Api = Hono<{ Variables: { user: User } }>;
type Owner = Pick<Customer, 'id' | 'name' | 'phone'>;

/** Telefone igual, mesmo escrito de outro jeito. */
export const phoneOwners = (db: DatabaseSync, phone: string) =>
  queries(db).all<Owner>("SELECT id, name, phone FROM customers WHERE phone <> '' ORDER BY id").filter((c) => phoneKey(c.phone) === phoneKey(phone));

export const forgottenOrders = (db: DatabaseSync, summary: string) => queries(db).all<ForgottenOrder>(
  `${summary.replace('SELECT ', `SELECT o.token, COALESCE(o.ready_at, o.created_at) since,
    (SELECT COUNT(*) FROM notices WHERE order_id = o.id AND kind = 'forgotten') notices, (SELECT MAX(created_at) FROM notices WHERE order_id = o.id AND kind = 'forgotten') lastNotice, `)}
   WHERE o.status = 'ready' AND COALESCE(o.ready_at, o.created_at) < ? ORDER BY since, o.id`, dayStart(addDays(localDay(), 1 - FORGOTTEN_DAYS)));

interface Deps { summary: string; orderDetail: (id: number) => OrderDetail; addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void }
/** Precisa vir antes de /customers/:id, para "duplicates" não ser lido como um número de cliente. */
export function registerFollowupRoutes(api: Api, db: DatabaseSync, { summary, orderDetail, addEvent }: Deps) {
  const { all, run } = queries(db);
  api.get('/customers/by-phone', (c) => c.json(phoneOwners(db, c.req.query('phone') ?? '')));
  api.get('/customers/duplicates', (c) => {
    const groups = Map.groupBy(all<Owner & { orders: number }>(`SELECT c.id, c.name, c.phone, (SELECT COUNT(*) FROM orders WHERE customer_id = c.id) orders FROM customers c WHERE c.phone <> '' ORDER BY c.id`), (x) => phoneKey(x.phone));
    return c.json([...groups.values()].filter((g) => g.length > 1));
  });

  api.get('/devices', (c) => {
    const serial = (c.req.query('serial') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (serial.length < 5) return c.json([]);
    const clean = [' ', '-', '.', '/'].reduce((sql, char) => `replace(${sql}, '${char}', '')`, 'upper(o.serial)');
    return c.json(all<DeviceVisit>(`SELECT o.id, o.status, o.device_type deviceType, o.brand, o.model, o.reported_issue reportedIssue, o.created_at createdAt, o.warranty_until warrantyUntil, c.name customerName
      FROM orders o JOIN customers c ON c.id = o.customer_id WHERE ${clean} = ? ORDER BY o.id DESC LIMIT 20`, serial));
  });

  /** Uma semana de trabalho por fazer, mais o que está atrasado ou sem data. Aparelho pronto não ocupa mais a bancada. */
  api.get('/agenda', (c) => {
    const from = z.iso.date('Data inválida.').parse(c.req.query('from') ?? localDay());
    const to = addDays(from, 6);
    return c.json({ from, to, appointments: appointmentsOf(db, "a.status <> 'canceled' AND (a.day BETWEEN ? AND ? OR (a.status = 'open' AND a.day < ?)) ORDER BY a.day, a.time, a.id", from, to, localDay()), team: all("SELECT id, name FROM users WHERE active = 1 AND role <> 'attendant' ORDER BY name COLLATE NOCASE"),
      orders: all<OrderSummary>(`${summary} WHERE o.status NOT IN ('ready', 'delivered', 'canceled') AND (o.due_date IS NULL OR o.due_date <= ?) ORDER BY o.due_date, o.id`, to > localDay() ? to : localDay()) } satisfies Agenda);
  });

  api.get('/forgotten', (c) => c.json(forgottenOrders(db, summary)));
  /** O sistema só sabe que a conversa foi aberta. O envio quem faz é a pessoa, no WhatsApp. `other`: avisou por telefone ou na loja. */
  api.post('/orders/:id/notices', async (c) => {
    const { kind, other } = await body(c, z.object({ kind: z.enum(MESSAGE_KINDS), other: z.boolean().default(false) }));
    const id = idParam(c);
    transaction(db, () => {
      orderDetail(id);
      run('INSERT INTO notices (order_id, kind, user_id, created_at) VALUES (?, ?, ?, ?)', id, kind, c.var.user.id, now());
      addEvent(id, c.var.user.id, `${other ? 'Cliente avisado por outro meio' : 'Conversa aberta no WhatsApp'}: ${MESSAGE_LABEL[kind].toLowerCase()}`, false);
    });
    return c.json(orderDetail(id), 201);
  });
}

export function registerMergeRoute(api: Api, db: DatabaseSync, audit: Audit) {
  const { get, run } = queries(db);
  api.post('/admin/customers/merge', async (c) => {
    const { keep, remove } = await body(c, z.object({ keep: z.int(), remove: z.int() }));
    if (keep === remove) fail(400, 'Escolha dois cadastros diferentes.');
    transaction(db, () => {
      const read = (id: number) => get<Customer>('SELECT id, name, phone, email, document, notes, source FROM customers WHERE id = ?', id) ?? fail(404, 'Cliente não encontrado.');
      const [kept, removed] = [read(keep), read(remove)];
      // Nada se perde: dados que só o outro cadastro tinha passam para o que fica.
      run('UPDATE customers SET source = ?, email = ?, document = ?, notes = ? WHERE id = ?', kept.source || removed.source, kept.email || removed.email, kept.document || removed.document,
        [kept.notes, removed.notes, removed.document && kept.document && removed.document !== kept.document && `Outro documento: ${removed.document}`, removed.email && kept.email && removed.email !== kept.email && `Outro e-mail: ${removed.email}`].filter(Boolean).join('\n').slice(0, 1000), keep);
      const { changes } = run('UPDATE orders SET customer_id = ? WHERE customer_id = ?', keep, remove);
      run('UPDATE sales SET customer_id = ? WHERE customer_id = ?', keep, remove);
      run('UPDATE used_devices SET seller_id = ? WHERE seller_id = ?', keep, remove);
      run('UPDATE company_invoices SET customer_id = ? WHERE customer_id = ?', keep, remove);
      run('UPDATE customers SET billing_days = COALESCE(billing_days, (SELECT billing_days FROM customers WHERE id = ?)) WHERE id = ?', remove, keep);
      run('DELETE FROM customers WHERE id = ?', remove);
      audit(c.var.user.id, 'customers', `Cadastro de ${removed.name} (${removed.phone}) juntado ao de ${kept.name}. Ordens passadas: ${changes}`);
    });
    return c.json({ ok: true });
  });
}

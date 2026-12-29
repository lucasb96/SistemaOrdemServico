/** Orçamento rápido: preço passado no balcão ou no WhatsApp, sem abrir ordem. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type Estimate, type EstimateList, type User } from '../shared/domain.ts';
import { transaction } from './db.ts';
import { addDays, body, cents, dayStart, fail, idParam, localDay, now, queries, required, text } from './http.ts';

const LIMIT = 200;
const RECENT_DAYS = 90;
export const estimatesOf = (db: DatabaseSync, where: string, ...args: (string | number)[]) => queries(db).all<Estimate>(
  `SELECT e.id, e.name, e.phone, e.device_type deviceType, e.brand, e.model, e.issue, e.service, e.price_cents priceCents, e.until, e.status, e.order_id orderId, e.lost_reason lostReason, e.notified_at notifiedAt, e.created_at createdAt, u.name author
   FROM estimates e JOIN users u ON u.id = e.user_id WHERE ${where}`, ...args);

/** Chamada ao abrir a ordem: o orçamento sai da lista e o serviço combinado já entra nos itens, para conferir. */
export function convertEstimate(db: DatabaseSync, id: number, orderId: number) {
  const { run } = queries(db);
  const e = estimatesOf(db, 'e.id = ?', id)[0] ?? fail(400, 'Orçamento rápido não encontrado.');
  if (e.status === 'converted') fail(409, 'Este orçamento rápido já virou uma ordem.');
  run("UPDATE estimates SET status = 'converted', order_id = ?, lost_reason = '' WHERE id = ?", orderId, id);
  run("INSERT INTO order_items (order_id, kind, description, quantity, unit_cents) VALUES (?, 'service', ?, 1, ?)", orderId, e.service, e.priceCents);
}

export function registerEstimateRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync) {
  const { get, run } = queries(db);
  const schema = z.object({
    name: required(120), phone: text(30).refine((v) => { const n = v.replace(/\D/g, '').length; return n >= 10 && n <= 13; }, 'Informe o telefone com DDD.'),
    deviceType: required(60), brand: text(60).default(''), model: text(100).default(''), issue: text(1000).default(''), service: required(200), priceCents: cents.min(1, 'Informe um valor maior que zero.'), until: z.iso.date('Data inválida.').nullable().default(null),
  });
  const find = (id: number) => estimatesOf(db, 'e.id = ?', id)[0] ?? fail(404, 'Orçamento rápido não encontrado.');
  const open = (id: number) => { const e = find(id); return e.status === 'open' ? e : fail(409, 'Este orçamento rápido já foi encerrado.'); };
  const list = (): EstimateList => {
    const recent = get<{ total: number; converted: number; lost: number }>("SELECT COUNT(*) total, COALESCE(SUM(status = 'converted'), 0) converted, COALESCE(SUM(status = 'lost'), 0) lost FROM estimates WHERE created_at >= ?", dayStart(addDays(localDay(), -RECENT_DAYS)))!;
    return { estimates: estimatesOf(db, `1 ORDER BY e.status <> 'open', e.id DESC LIMIT ${LIMIT}`), recent };
  };
  api.get('/estimates', (c) => c.json(list()));
  api.get('/estimates/:id', (c) => c.json(find(idParam(c))));
  api.post('/estimates', async (c) => {
    const v = await body(c, schema);
    const id = Number(run('INSERT INTO estimates (user_id, name, phone, device_type, brand, model, issue, service, price_cents, until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      c.var.user.id, v.name, v.phone, v.deviceType, v.brand, v.model, v.issue, v.service, v.priceCents, v.until, now()).lastInsertRowid);
    return c.json(find(id), 201);
  });
  api.put('/estimates/:id', async (c) => {
    const v = await body(c, schema);
    const { id } = open(idParam(c));
    run('UPDATE estimates SET name = ?, phone = ?, device_type = ?, brand = ?, model = ?, issue = ?, service = ?, price_cents = ?, until = ? WHERE id = ?', v.name, v.phone, v.deviceType, v.brand, v.model, v.issue, v.service, v.priceCents, v.until, id);
    return c.json(find(id));
  });
  api.post('/estimates/:id/notices', (c) => {
    const { id } = open(idParam(c));
    run('UPDATE estimates SET notified_at = ? WHERE id = ?', now(), id);
    return c.json(find(id), 201);
  });
  api.post('/estimates/:id/lost', async (c) => {
    const { reason } = await body(c, z.object({ reason: text(200).default('') }));
    const { id } = open(idParam(c));
    run("UPDATE estimates SET status = 'lost', lost_reason = ? WHERE id = ?", reason, id);
    return c.json(find(id));
  });
  api.post('/estimates/:id/reopen', (c) => {
    transaction(db, () => {
      const e = find(idParam(c));
      if (e.status !== 'lost') fail(409, 'Só dá para reabrir um orçamento que o cliente não quis.');
      run("UPDATE estimates SET status = 'open', lost_reason = '' WHERE id = ?", e.id);
    });
    return c.json(find(idParam(c)));
  });
}

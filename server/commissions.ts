/** Fechamento e pagamento das comissões dos técnicos. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type CommissionDetail, type CommissionList, type CommissionOrder, type CommissionPayment, type CommissionPending, METHODS, money, type User } from '../shared/domain.ts';
import type { Audit } from './audit.ts';
import { transaction } from './db.ts';
import { addDays, body, cents, dayStart, fail, idParam, localDay, now, queries } from './http.ts';
import { addExpense, isDayClosed } from './sales.ts';

const br = (day: string) => day.split('-').reverse().join('/');
const ORDER = `SELECT o.id, o.technician_id technicianId, trim(o.device_type || ' ' || o.brand || ' ' || o.model) device, o.delivered_at deliveredAt, o.commission_cents commissionCents,
  (SELECT COALESCE(SUM(quantity * unit_cents), 0) FROM order_lines WHERE order_id = o.id) billedCents FROM orders o`;
const PAYMENT = `SELECT k.id, k.technician_id technicianId, t.name, k.until_day until, k.amount_cents amountCents, e.method, k.created_at createdAt, u.name author, k.voided_at IS NOT NULL voided,
  (SELECT COUNT(*) FROM orders WHERE commission_payment_id = k.id) count FROM commission_payments k JOIN users t ON t.id = k.technician_id JOIN users u ON u.id = k.user_id LEFT JOIN expenses e ON e.id = k.expense_id`;

export function registerCommissionRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, audit: Audit) {
  const { all, get, run } = queries(db);
  const toPayment = (p: CommissionPayment): CommissionPayment => ({ ...p, voided: Boolean(p.voided), day: localDay(new Date(p.createdAt)) });
  const pending = (until: string): CommissionPending[] => {
    const orders = all<CommissionOrder & { technicianId: number }>(`${ORDER} WHERE o.status = 'delivered' AND o.commission_cents > 0 AND o.commission_payment_id IS NULL AND o.delivered_at < ? ORDER BY o.delivered_at, o.id`, dayStart(addDays(until, 1)));
    return [...Map.groupBy(orders, (o) => o.technicianId)].map(([technicianId, list]) => ({
      technicianId, name: get<{ name: string }>('SELECT name FROM users WHERE id = ?', technicianId)!.name,
      orders: list.map(({ technicianId: _id, ...o }) => o), totalCents: list.reduce((n, o) => n + o.commissionCents, 0),
    })).sort((a, b) => a.name.localeCompare(b.name));
  };
  const list = (until: string): CommissionList => ({ until, pending: pending(until), payments: all<CommissionPayment>(`${PAYMENT} ORDER BY k.id DESC LIMIT 50`).map(toPayment) });
  const day = z.iso.date('Data inválida.');

  api.get('/admin/commissions', (c) => c.json(list(day.parse(c.req.query('until') ?? localDay()))));
  api.get('/admin/commissions/:id', (c) => {
    const payment = toPayment(get<CommissionPayment>(`${PAYMENT} WHERE k.id = ?`, idParam(c)) ?? fail(404, 'Pagamento não encontrado.'));
    return c.json({ ...payment, orders: all<CommissionOrder>(`${ORDER} WHERE o.commission_payment_id = ? ORDER BY o.delivered_at, o.id`, payment.id) } satisfies CommissionDetail);
  });
  api.post('/admin/commissions', async (c) => {
    // `totalCents` é o valor que estava na tela: se uma entrega mudou a conta nesse meio tempo, a pessoa confere de novo.
    const v = await body(c, z.object({ technicianId: z.int(), until: day, method: z.enum(METHODS).nullable(), totalCents: cents }));
    const id = transaction(db, () => {
      const row = pending(v.until).find((p) => p.technicianId === v.technicianId) ?? fail(409, 'Não há comissão em aberto até este dia.');
      if (row.totalCents !== v.totalCents) fail(409, `A comissão mudou para ${money(row.totalCents)}. Confira antes de pagar.`);
      const today = localDay();
      if (v.method && isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Reabra-o para pagar a comissão.');
      const expense = v.method ? addExpense(db, c.var.user.id, { kind: 'salaries', description: `Comissão de ${row.name} até ${br(v.until)}`, method: v.method, amountCents: row.totalCents, day: today }) : null;
      const payment = Number(run('INSERT INTO commission_payments (technician_id, user_id, until_day, amount_cents, expense_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', v.technicianId, c.var.user.id, v.until, row.totalCents, expense, now()).lastInsertRowid);
      for (const o of row.orders) run('UPDATE orders SET commission_payment_id = ? WHERE id = ?', payment, o.id);
      audit(c.var.user.id, 'money', `Comissão de ${row.name} até ${br(v.until)} ${v.method ? 'paga' : 'marcada como já paga'}: ${money(row.totalCents)}`);
      return payment;
    });
    return c.json({ id }, 201);
  });
  api.post('/admin/commissions/:id/void', (c) => {
    const id = idParam(c);
    transaction(db, () => {
      const payment = get<{ name: string; cents: number; expense: number | null; day: string | null; voided: number }>(`SELECT t.name, k.amount_cents cents, k.expense_id expense, e.day, k.voided_at IS NOT NULL voided
        FROM commission_payments k JOIN users t ON t.id = k.technician_id LEFT JOIN expenses e ON e.id = k.expense_id WHERE k.id = ?`, id) ?? fail(404, 'Pagamento não encontrado.');
      if (payment.voided) fail(409, 'Este pagamento já foi cancelado.');
      if (payment.day && isDayClosed(db, payment.day)) fail(409, `O caixa de ${br(payment.day)} está fechado. Reabra-o para cancelar.`);
      if (payment.expense) run('UPDATE expenses SET voided_at = ? WHERE id = ?', now(), payment.expense);
      run('UPDATE orders SET commission_payment_id = NULL WHERE commission_payment_id = ?', id);
      run('UPDATE commission_payments SET voided_at = ? WHERE id = ?', now(), id);
      audit(c.var.user.id, 'money', `Pagamento da comissão de ${payment.name} cancelado: ${money(payment.cents)}`);
    });
    return c.json({ ok: true });
  });
}

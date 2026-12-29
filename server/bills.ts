/** Contas a pagar. Pagar uma conta lança a despesa no caixa do dia. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type Bill, EXPENSE_LABEL, MANUAL_EXPENSE_KINDS, METHODS, money, type User } from '../shared/domain.ts';
import type { Audit } from './audit.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries, required } from './http.ts';
import { isDayClosed } from './sales.ts';

const BILL = `SELECT b.id, b.kind, b.description, b.amount_cents amountCents, b.due, b.monthly, e.day paidDay, e.amount_cents paidCents
  FROM bills b LEFT JOIN expenses e ON e.id = b.expense_id WHERE b.canceled_at IS NULL`;
const toBill = (b: Bill): Bill => ({ ...b, monthly: Boolean(b.monthly) });
const amountCents = cents.min(1, 'Informe um valor maior que zero.');

/** Mesmo dia do mês seguinte. Uma conta do dia 31 cai no último dia dos meses menores e volta ao 31 depois. */
export function nextMonth(due: string, day: number) {
  const [year, month] = due.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month + 1, 0));
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last.getUTCDate())).padStart(2, '0')}`;
}
export const addBill = (db: DatabaseSync, userId: number, b: { kind: string; description: string; amountCents: number; due: string; monthly: boolean }, day = Number(b.due.slice(8))) =>
  Number(queries(db).run('INSERT INTO bills (user_id, kind, description, amount_cents, due, monthly, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    userId, b.kind, b.description, b.amountCents, b.due, b.monthly ? 1 : 0, day, now()).lastInsertRowid);
export const openBills = (db: DatabaseSync) => queries(db).all<Bill>(`${BILL} AND b.expense_id IS NULL ORDER BY b.due, b.id`).map(toBill);

export function registerBillRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, audit: Audit) {
  const { all, get, run } = queries(db);
  const schema = z.object({ kind: z.enum(MANUAL_EXPENSE_KINDS), description: required(200), amountCents, due: z.iso.date('Data inválida.'), monthly: z.boolean() });
  const open = (id: number) => {
    const bill = get<Bill>(`${BILL} AND b.id = ?`, id) ?? fail(404, 'Conta não encontrada.');
    return bill.paidDay ? fail(409, 'Esta conta já foi paga. Para desfazer, cancele a despesa no Caixa.') : bill;
  };
  const reply = () => ({ open: openBills(db), paid: all<Bill>(`${BILL} AND b.expense_id IS NOT NULL ORDER BY e.day DESC, b.id DESC LIMIT 50`).map(toBill) });

  api.get('/admin/bills', (c) => c.json(reply()));
  api.post('/admin/bills', async (c) => {
    const v = await body(c, schema);
    addBill(db, c.var.user.id, v);
    return c.json(reply(), 201);
  });
  api.put('/admin/bills/:id', async (c) => {
    const v = await body(c, schema);
    const id = idParam(c);
    transaction(db, () => {
      const before = open(id);
      run('UPDATE bills SET kind = ?, description = ?, amount_cents = ?, due = ?, monthly = ?, day = CASE WHEN due = ? THEN day ELSE ? END WHERE id = ?',
        v.kind, v.description, v.amountCents, v.due, v.monthly ? 1 : 0, v.due, Number(v.due.slice(8)), id);
      if (before.amountCents !== v.amountCents) audit(c.var.user.id, 'money', `Conta ${v.description}: de ${money(before.amountCents)} para ${money(v.amountCents)}`);
    });
    return c.json(reply());
  });
  api.post('/admin/bills/:id/pay', async (c) => {
    const v = await body(c, z.object({ method: z.enum(METHODS), amountCents }));
    const id = idParam(c);
    const today = localDay();
    transaction(db, () => {
      const bill = open(id);
      if (isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Reabra-o para pagar a conta.');
      const expense = Number(run('INSERT INTO expenses (user_id, kind, description, method, amount_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        c.var.user.id, bill.kind, bill.description, v.method, v.amountCents, today, now()).lastInsertRowid);
      run('UPDATE bills SET expense_id = ? WHERE id = ?', expense, id);
      const { day, next } = get<{ day: number; next: number | null }>('SELECT day, next_id next FROM bills WHERE id = ?', id)!;
      // Se o pagamento foi desfeito e refeito, a conta do mês seguinte já existe.
      if (bill.monthly && !next) run('UPDATE bills SET next_id = ? WHERE id = ?', addBill(db, c.var.user.id, { ...bill, due: nextMonth(bill.due, day) }, day), id);
    });
    return c.json(reply());
  });
  api.post('/admin/bills/:id/cancel', (c) => {
    const id = idParam(c);
    transaction(db, () => {
      const bill = open(id);
      run('UPDATE bills SET canceled_at = ? WHERE id = ?', now(), id);
      audit(c.var.user.id, 'money', `Conta excluída: ${bill.description}, ${money(bill.amountCents)} (${EXPENSE_LABEL[bill.kind]})`);
    });
    return c.json(reply());
  });
}

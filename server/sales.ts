/** Venda de balcão, serviços com preço pronto e despesas. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { cardFee, type Expense, EXPENSE_KINDS, METHODS, money, type Sale, type SaleItem, type SalePayment, type Service, type Shop, totalCents, type User } from '../shared/domain.ts';
import { type Audit, describeChanges } from './audit.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';

type Env = { Variables: { user: User } };
const day = z.iso.date('Data inválida.');
export const yesNo = (value: boolean) => (value ? 'sim' : 'não');
const SALE = `SELECT s.id, s.day, s.note, s.created_at createdAt, s.voided_at IS NOT NULL voided, u.name author FROM sales s JOIN users u ON u.id = s.user_id`;

export const isDayClosed = (db: DatabaseSync, d: string) => queries(db).get('SELECT 1 FROM cash_closings WHERE day = ?', d) !== undefined;
export function salesOf(db: DatabaseSync, d: string): Sale[] {
  const { all } = queries(db);
  return all<Omit<Sale, 'items' | 'payments' | 'totalCents'>>(`${SALE} WHERE s.day = ? ORDER BY s.id`, d).map((s) => {
    const items = all<SaleItem>('SELECT description, quantity, unit_cents unitCents, part_id partId FROM sale_items WHERE sale_id = ? ORDER BY id', s.id);
    const payments = all<SalePayment>('SELECT method, amount_cents amountCents FROM sale_payments WHERE sale_id = ? ORDER BY id', s.id);
    return { ...s, voided: Boolean(s.voided), payments, items, totalCents: totalCents(items) };
  });
}
export const expensesOf = (db: DatabaseSync, d: string) => queries(db).all<Expense>(
  `SELECT e.id, e.day, e.kind, e.description, e.method, e.amount_cents amountCents, e.created_at createdAt, e.voided_at IS NOT NULL voided, u.name author
   FROM expenses e JOIN users u ON u.id = e.user_id WHERE e.day = ? ORDER BY e.id`, d).map((e) => ({ ...e, voided: Boolean(e.voided) }));

export function registerSalesRoutes(api: Hono<Env>, db: DatabaseSync, audit: Audit, shop: () => Shop) {
  const { all, get, run } = queries(db);

  api.get('/sales/:day', (c) => c.json(salesOf(db, day.parse(c.req.param('day')))));
  api.post('/sales', async (c) => {
    const v = await body(c, z.object({
      payments: z.array(z.object({ method: z.enum(METHODS), amountCents: cents.min(1, 'Informe um valor maior que zero.') })).min(1, 'Informe o pagamento.').max(METHODS.length), note: text(200).default(''),
      items: z.array(z.object({ description: required(200), quantity: z.int().min(1, 'Quantidade inválida.').max(9999), unitCents: cents, partId: z.int().nullable().default(null) }))
        .min(1, 'Adicione pelo menos um item.').max(100),
    }));
    const today = localDay();
    const id = transaction(db, () => {
      if (isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      const total = totalCents(v.items);
      if (!total) fail(400, 'O total da venda precisa ser maior que zero.');
      const paid = v.payments.reduce((n, p) => n + p.amountCents, 0);
      if (paid !== total) fail(400, `Os pagamentos somam ${money(paid)}, mas a venda é de ${money(total)}.`);
      const saleId = Number(run('INSERT INTO sales (user_id, note, day, created_at) VALUES (?, ?, ?, ?)', c.var.user.id, v.note, today, now()).lastInsertRowid);
      const store = shop();
      for (const p of v.payments) run('INSERT INTO sale_payments (sale_id, method, amount_cents, fee_cents) VALUES (?, ?, ?, ?)', saleId, p.method, p.amountCents, cardFee(store, p.method, p.amountCents));
      for (const item of v.items) {
        let cost = 0;
        if (item.partId !== null) {
          const part = get<{ name: string; quantity: number; cost: number }>('SELECT name, quantity, cost_cents cost FROM parts WHERE id = ?', item.partId) ?? fail(400, 'Peça não encontrada no estoque.');
          if (part.quantity < item.quantity) fail(409, `Estoque insuficiente de ${part.name}: há ${part.quantity}.`);
          cost = part.cost;
          run('UPDATE parts SET quantity = quantity - ? WHERE id = ?', item.quantity, item.partId);
          run('INSERT INTO stock_movements (part_id, user_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?)', item.partId, c.var.user.id, -item.quantity, `Venda ${saleId}`, now());
        }
        run('INSERT INTO sale_items (sale_id, part_id, description, quantity, unit_cents, cost_cents) VALUES (?, ?, ?, ?, ?, ?)', saleId, item.partId, item.description, item.quantity, item.unitCents, cost);
      }
      return saleId;
    });
    return c.json({ id }, 201);
  });
  api.post('/sales/:id/void', (c) => {
    const id = idParam(c);
    transaction(db, () => {
      const sale = get<{ day: string; voided: number }>('SELECT day, voided_at IS NOT NULL voided FROM sales WHERE id = ?', id) ?? fail(404, 'Venda não encontrada.');
      if (sale.voided) fail(409, 'Esta venda já foi cancelada.');
      if (sale.day !== localDay() || isDayClosed(db, sale.day)) fail(409, 'Só dá para cancelar no mesmo dia, com o caixa aberto. Depois disso, registre uma despesa no Caixa e a entrada da peça no Estoque.');
      run('UPDATE sales SET voided_at = ? WHERE id = ?', now(), id);
      for (const item of all<{ partId: number; quantity: number }>('SELECT part_id partId, quantity FROM sale_items WHERE sale_id = ? AND part_id IS NOT NULL', id)) {
        run('UPDATE parts SET quantity = quantity + ? WHERE id = ?', item.quantity, item.partId);
        run('INSERT INTO stock_movements (part_id, user_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?)', item.partId, c.var.user.id, item.quantity, `Venda ${id} cancelada`, now());
      }
      audit(c.var.user.id, 'money', `Venda ${id} cancelada`);
    });
    return c.json({ ok: true });
  });

  const serviceSchema = z.object({ name: required(200), priceCents: cents, partId: z.int().nullable().default(null), active: z.boolean().default(true) });
  const checkPart = (id: number | null) => { if (id !== null && !get('SELECT 1 FROM parts WHERE id = ?', id)) fail(400, 'Peça não encontrada no estoque.'); };
  api.get('/services', (c) => c.json(all<Service>(
    `SELECT s.id, s.name, s.price_cents priceCents, s.part_id partId, p.name partName, s.active
     FROM services s LEFT JOIN parts p ON p.id = s.part_id ORDER BY s.active DESC, s.name COLLATE NOCASE`).map((s) => ({ ...s, active: Boolean(s.active) }))));
  api.post('/services', async (c) => {
    const v = await body(c, serviceSchema);
    checkPart(v.partId);
    return c.json({ id: Number(run('INSERT INTO services (name, price_cents, part_id) VALUES (?, ?, ?)', v.name, v.priceCents, v.partId).lastInsertRowid) }, 201);
  });
  api.put('/services/:id', async (c) => {
    const v = await body(c, serviceSchema);
    checkPart(v.partId);
    const before = get<{ name: string; priceCents: number; partId: number | null; active: number }>('SELECT name, price_cents priceCents, part_id partId, active FROM services WHERE id = ?', idParam(c)) ?? fail(404, 'Serviço não encontrado.');
    run('UPDATE services SET name = ?, price_cents = ?, part_id = ?, active = ? WHERE id = ?', v.name, v.priceCents, v.partId, v.active ? 1 : 0, idParam(c));
    const changed = describeChanges({ ...before, active: Boolean(before.active) }, v, { name: ['Nome'], priceCents: ['Preço', money], active: ['Em uso', yesNo] });
    if (changed) audit(c.var.user.id, 'stock', `Serviço ${before.name}: ${changed}`);
    return c.json({ ok: true });
  });
}

/** Despesas ficam no Caixa, que é só do administrador. */
export function registerExpenseRoutes(api: Hono<Env>, db: DatabaseSync, audit: Audit, reply: (d: string) => unknown) {
  const { get, run } = queries(db);
  const open = (d: string) => { if (isDayClosed(db, d)) fail(409, 'O caixa deste dia está fechado. Reabra-o para mudar as despesas.'); };
  api.post('/admin/cash/:day/expenses', async (c) => {
    const d = day.parse(c.req.param('day'));
    const v = await body(c, z.object({ kind: z.enum(EXPENSE_KINDS), description: required(200), method: z.enum(METHODS), amountCents: cents.min(1, 'Informe um valor maior que zero.') }));
    if (d > localDay()) fail(400, 'Este dia ainda não chegou.');
    transaction(db, () => {
      open(d);
      run('INSERT INTO expenses (user_id, kind, description, method, amount_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', c.var.user.id, v.kind, v.description, v.method, v.amountCents, d, now());
    });
    return c.json(reply(d) as object, 201);
  });
  api.post('/admin/cash/:day/expenses/:id/void', (c) => {
    const d = day.parse(c.req.param('day'));
    transaction(db, () => {
      open(d);
      const e = get<{ voided: number; cents: number; description: string }>('SELECT voided_at IS NOT NULL voided, amount_cents cents, description FROM expenses WHERE id = ? AND day = ?', idParam(c), d) ?? fail(404, 'Despesa não encontrada.');
      if (e.voided) fail(409, `A despesa de ${money(e.cents)} já foi cancelada.`);
      run('UPDATE expenses SET voided_at = ? WHERE id = ?', now(), idParam(c));
      // A conta que gerou esta despesa volta a ficar em aberto.
      run('UPDATE bills SET expense_id = NULL WHERE expense_id = ?', idParam(c));
      audit(c.var.user.id, 'money', `Despesa cancelada: ${e.description}, ${money(e.cents)}`);
    });
    return c.json(reply(d) as object);
  });
}

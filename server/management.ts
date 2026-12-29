/** Estoque, pagamentos, caixa e relatórios. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  BILL_WARNING_DAYS, cardFee, type CashDay, cashTotals, type Dashboard, type DashboardOrder, type DashboardPart, type OpenBalance, dueCents, type Item, METHOD_LABEL, METHODS, money, type OrderDetail, type Part, type Payment, QUOTE_WAIT_DAYS, type QuoteStatus,
  type Report, type Shop, signedCents, type Status, type StockMovement, totalCents, type User,
} from '../shared/domain.ts';
import { type Audit, describeChanges } from './audit.ts';
import { openBills } from './bills.ts';
import { transaction } from './db.ts';
import { forgottenOrders } from './followup.ts';
import { checkCode } from './inventory.ts';
import { expensesOf, isDayClosed, registerExpenseRoutes, registerSalesRoutes, salesOf, yesNo } from './sales.ts';
import { addDays, body, cents, dayStart, fail, idParam, localDay, now, queries, required, text } from './http.ts';

type Env = { Variables: { user: User } };
interface OrderState { id: number; status: Status; quoteStatus: QuoteStatus; diagnosticFeeCents: number }
interface Deps {
  orderRow: (id: number) => OrderState;
  orderDetail: (id: number) => OrderDetail;
  itemsOf: (id: number) => Item[];
  summary: string;
  audit: Audit;
  shop: () => Shop;
  addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void;
}

const PAYMENT = `SELECT p.id, p.order_id orderId, p.kind, p.method, p.amount_cents amountCents, p.day, p.created_at createdAt,
  p.voided_at IS NOT NULL voided, u.name author FROM payments p JOIN users u ON u.id = p.user_id`;
const PART = `SELECT id, name, sku, quantity, min_quantity minQuantity, cost_cents costCents, price_cents priceCents, active FROM parts`;
const br = (d: string) => d.split('-').reverse().join('/');
const day = z.iso.date('Data inválida.');
export const periodSchema = z.object({ from: day, to: day }).refine((v) => v.from <= v.to, 'A data inicial deve vir antes da final.');

export function paymentsOf(db: DatabaseSync, orderId: number): Payment[] {
  return queries(db).all<Payment>(`${PAYMENT} WHERE p.order_id = ? ORDER BY p.id`, orderId).map((p) => ({ ...p, voided: Boolean(p.voided) }));
}
export const paidCents = (payments: Payment[]) => payments.reduce((sum, p) => sum + signedCents(p), 0);

/**
 * Deixa o estoque de acordo com a ordem: as peças ficam retiradas enquanto ela está em conserto, pronta ou entregue.
 * O que já foi retirado é lido das movimentações, então pode ser chamada quantas vezes for preciso.
 */
export function syncStock(db: DatabaseSync, order: OrderState, items: Item[], userId: number) {
  const { all, get, run } = queries(db);
  // Ao parar para esperar outra peça, o que já foi usado continua no aparelho.
  if (order.status === 'waiting_part') return;
  const wanted = new Map<number, number>();
  if (['repairing', 'ready', 'delivered'].includes(order.status) && order.quoteStatus !== 'rejected')
    for (const i of items) if (i.partId) wanted.set(i.partId, (wanted.get(i.partId) ?? 0) + i.quantity);
  const taken = new Map(all<{ partId: number; n: number }>(
    'SELECT part_id partId, -SUM(delta) n FROM stock_movements WHERE order_id = ? GROUP BY part_id', order.id).map((r) => [r.partId, r.n]));
  for (const partId of new Set([...wanted.keys(), ...taken.keys()])) {
    const delta = (taken.get(partId) ?? 0) - (wanted.get(partId) ?? 0);
    if (!delta) continue;
    const part = get<{ name: string; quantity: number }>('SELECT name, quantity FROM parts WHERE id = ?', partId)!;
    if (delta < 0 && part.quantity + delta < 0)
      fail(409, `Estoque insuficiente de ${part.name}: há ${part.quantity}, são necessárias ${-delta}. Registre a entrada em Estoque.`);
    run('UPDATE parts SET quantity = quantity + ? WHERE id = ?', delta, partId);
    run('INSERT INTO stock_movements (part_id, order_id, user_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      partId, order.id, userId, delta, delta < 0 ? 'Usada na ordem' : 'Devolvida pela ordem', now());
  }
}

/** Ordens encerradas em que o cliente ainda deve ou a loja precisa devolver. A conta é a mesma da tela da ordem. */
export function openBalances(db: DatabaseSync): OpenBalance[] {
  return queries(db).all<OpenBalance & OrderState & { total: number; paid: number }>(
    `SELECT o.id, o.token, o.status, o.quote_status quoteStatus, o.diagnostic_fee_cents diagnosticFeeCents, o.device_type deviceType, o.brand, o.model,
      c.id customerId, c.name customerName, c.phone customerPhone,
      COALESCE(o.delivered_at, (SELECT MAX(created_at) FROM order_events WHERE order_id = o.id AND message = 'Cancelado'), o.created_at) closedAt,
      (SELECT COALESCE(SUM(quantity * unit_cents), 0) FROM order_items WHERE order_id = o.id) total,
      (SELECT COALESCE(SUM(CASE kind WHEN 'refund' THEN -amount_cents ELSE amount_cents END), 0) FROM payments WHERE order_id = o.id AND voided_at IS NULL) paid
     FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status IN ('delivered', 'canceled') ORDER BY closedAt, o.id`)
    .map(({ total, paid, quoteStatus, diagnosticFeeCents, ...o }) => ({ ...o, balanceCents: dueCents({ status: o.status, quoteStatus, diagnosticFeeCents }, total) - paid }))
    .filter((o) => o.balanceCents !== 0);
}

export function registerStaffRoutes(api: Hono<Env>, db: DatabaseSync, { orderRow, orderDetail, itemsOf, summary, addEvent, audit, shop }: Deps) {
  const { all, get, run } = queries(db);
  const isClosed = (d: string) => isDayClosed(db, d);
  registerSalesRoutes(api, db, audit, shop);

  // ---------- Painel do dia ----------
  api.get('/dashboard', (c) => {
    const today = localDay();
    const orders = <T = DashboardOrder>(since: string, where: string, ...args: string[]) =>
      all<T>(`${summary.replace('SELECT ', `SELECT o.token, ${since} since, `)} WHERE ${where} ORDER BY since, o.id LIMIT 50`, ...args);
    const debts = openBalances(db).filter((o) => o.balanceCents > 0);
    // Quem espera peça tem um grupo próprio, que mostra o motivo da espera.
    const working = "o.status NOT IN ('waiting_part', 'ready', 'delivered', 'canceled')";
    const soon = c.var.user.role === 'admin' ? openBills(db).filter((b) => b.due <= addDays(today, BILL_WARNING_DAYS)) : null;
    const result: Dashboard = {
      forgotten: forgottenOrders(db, summary).length,
      bills: soon && { count: soon.length, cents: soon.reduce((n, b) => n + b.amountCents, 0), late: soon.filter((b) => b.due < today).length },
      debts: { count: debts.length, cents: debts.reduce((n, o) => n + o.balanceCents, 0) },
      parts: orders<DashboardPart>('o.part_description partDescription, o.part_supplier partSupplier, o.part_eta', "o.status = 'waiting_part'"),
      late: orders('o.due_date', `${working} AND o.due_date < ?`, today),
      today: orders('o.due_date', `${working} AND o.due_date = ?`, today),
      waiting: orders('COALESCE(o.quote_sent_at, o.created_at)', "o.status = 'awaiting_approval' AND COALESCE(o.quote_sent_at, o.created_at) < ?", dayStart(addDays(today, 1 - QUOTE_WAIT_DAYS))),
      ready: orders('COALESCE(o.ready_at, o.created_at)', "o.status = 'ready'"),
      lowParts: all('SELECT id, name, quantity, min_quantity minQuantity FROM parts WHERE active = 1 AND quantity <= min_quantity ORDER BY quantity, name COLLATE NOCASE LIMIT 50'),
    };
    return c.json(result);
  });

  // ---------- Pagamentos ----------
  api.post('/orders/:id/payments', async (c) => {
    const v = await body(c, z.object({
      kind: z.enum(['payment', 'refund']), method: z.enum(METHODS), amountCents: cents.min(1, 'Informe um valor maior que zero.'),
    }));
    const id = idParam(c);
    transaction(db, () => {
      const order = orderRow(id);
      const today = localDay();
      if (isClosed(today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      const paid = paidCents(paymentsOf(db, id));
      const balance = dueCents(order, totalCents(itemsOf(id))) - paid;
      if (v.kind === 'payment' && v.amountCents > balance)
        fail(409, balance > 0 ? `O valor passa do saldo em aberto, que é ${money(balance)}.` : 'Esta ordem não tem saldo em aberto. Monte o orçamento antes de receber.');
      if (v.kind === 'refund' && v.amountCents > paid) fail(409, `Só é possível devolver o que foi pago: ${money(paid)}.`);
      run('INSERT INTO payments (order_id, user_id, kind, method, amount_cents, fee_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        // Na devolução a operadora também desfaz a taxa.
        id, c.var.user.id, v.kind, v.method, v.amountCents, cardFee(shop(), v.method, v.amountCents) * (v.kind === 'refund' ? -1 : 1), today, now());
      addEvent(id, c.var.user.id, `${v.kind === 'payment' ? 'Pagamento' : 'Devolução'} de ${money(v.amountCents)}, ${METHOD_LABEL[v.method]}`, false);
    });
    return c.json(orderDetail(id), 201);
  });
  api.post('/orders/:id/payments/:payment/void', (c) => {
    const id = idParam(c);
    const paymentId = idParam(c, 'payment');
    transaction(db, () => {
      const payments = paymentsOf(db, id);
      const p = payments.find((x) => x.id === paymentId) ?? fail(404, 'Pagamento não encontrado.');
      if (p.voided) fail(409, 'Este lançamento já foi estornado.');
      if (p.day !== localDay() || isClosed(p.day)) fail(409, 'Só dá para estornar no mesmo dia, com o caixa aberto. Registre uma devolução.');
      if (paidCents(payments) - signedCents(p) < 0) fail(409, 'Estorne antes a devolução feita depois deste pagamento.');
      run('UPDATE payments SET voided_at = ? WHERE id = ?', now(), paymentId);
      addEvent(id, c.var.user.id, `Lançamento de ${money(p.amountCents)} estornado`, false);
    });
    return c.json(orderDetail(id));
  });

  // ---------- Estoque ----------
  const partSchema = z.object({
    name: required(200), sku: text(60).default(''), minQuantity: z.int().min(0).max(99999), costCents: cents, priceCents: cents, active: z.boolean().default(true),
  });
  const quantity = z.int().min(-99999).max(99999);
  const move = (partId: number, userId: number, delta: number, reason: string) =>
    run('INSERT INTO stock_movements (part_id, user_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?)', partId, userId, delta, reason, now());

  api.get('/parts', (c) => c.json(all<Part>(`${PART} ORDER BY active DESC, name COLLATE NOCASE`).map((p) => ({ ...p, active: Boolean(p.active) }))));
  api.post('/parts', async (c) => {
    const v = await body(c, partSchema.extend({ quantity: quantity.min(0) }));
    checkCode(db, v.sku);
    const id = transaction(db, () => {
      const partId = Number(run('INSERT INTO parts (name, sku, quantity, min_quantity, cost_cents, price_cents) VALUES (?, ?, ?, ?, ?, ?)',
        v.name, v.sku, v.quantity, v.minQuantity, v.costCents, v.priceCents).lastInsertRowid);
      if (v.quantity) move(partId, c.var.user.id, v.quantity, 'Estoque inicial');
      return partId;
    });
    return c.json({ id }, 201);
  });
  api.put('/parts/:id', async (c) => {
    const v = await body(c, partSchema);
    const row = get<Omit<Part, 'id' | 'quantity'>>('SELECT name, sku, min_quantity minQuantity, cost_cents costCents, price_cents priceCents, active FROM parts WHERE id = ?', idParam(c)) ?? fail(404, 'Peça não encontrada.');
    const before = { ...row, active: Boolean(row.active) };
    // Repetições antigas não impedem de mudar o preço ou o nome.
    if (v.active && (before.sku !== v.sku || !before.active)) checkCode(db, v.sku, idParam(c));
    run('UPDATE parts SET name = ?, sku = ?, min_quantity = ?, cost_cents = ?, price_cents = ?, active = ? WHERE id = ?',
      v.name, v.sku, v.minQuantity, v.costCents, v.priceCents, v.active ? 1 : 0, idParam(c));
    const changed = describeChanges(before, v, { name: ['Nome'], sku: ['Código'], costCents: ['Custo', money], priceCents: ['Preço', money], minQuantity: ['Aviso de reposição'], active: ['Em uso', yesNo] });
    if (changed) audit(c.var.user.id, 'stock', `${before.name}: ${changed}`);
    return c.json({ ok: true });
  });
  /** Entrada de várias peças de uma vez, como na conferência de uma compra com o leitor de código. */
  api.post('/parts/entries', async (c) => {
    const v = await body(c, z.object({
      reason: required(200),
      items: z.array(z.object({ partId: z.int(), quantity: z.int().min(1, 'Quantidade inválida.').max(9999) })).min(1, 'Adicione pelo menos uma peça.').max(200),
    }));
    transaction(db, () => {
      for (const item of v.items) {
        if (!run('UPDATE parts SET quantity = quantity + ? WHERE id = ?', item.quantity, item.partId).changes) fail(404, 'Peça não encontrada.');
        move(item.partId, c.var.user.id, item.quantity, v.reason);
      }
    });
    return c.json({ ok: true }, 201);
  });
  api.get('/parts/:id/movements', (c) => c.json(all<StockMovement>(
    `SELECT m.id, m.order_id orderId, m.delta, m.reason, m.created_at createdAt, u.name author
     FROM stock_movements m JOIN users u ON u.id = m.user_id WHERE m.part_id = ? ORDER BY m.id DESC LIMIT 50`, idParam(c))));
  api.post('/parts/:id/movements', async (c) => {
    const v = await body(c, z.object({ delta: quantity.refine((n) => n !== 0, 'Informe a quantidade.'), reason: required(200) }));
    const id = idParam(c);
    transaction(db, () => {
      const part = get<{ quantity: number }>('SELECT quantity FROM parts WHERE id = ?', id) ?? fail(404, 'Peça não encontrada.');
      if (part.quantity + v.delta < 0) fail(409, `Só há ${part.quantity} em estoque.`);
      run('UPDATE parts SET quantity = quantity + ? WHERE id = ?', v.delta, id);
      move(id, c.var.user.id, v.delta, v.reason);
    });
    return c.json({ ok: true }, 201);
  });
}

/** Devolve a função que monta o relatório, usada também na planilha. */
export function registerAdminRoutes(api: Hono<Env>, db: DatabaseSync, audit: Audit) {
  const { all, get, run } = queries(db);

  // ---------- Caixa ----------
  const cashDay = (d: string): CashDay => ({
    day: d,
    payments: all<Payment>(`${PAYMENT} WHERE p.day = ? ORDER BY p.id`, d).map((p) => ({ ...p, voided: Boolean(p.voided) })),
    sales: salesOf(db, d),
    expenses: expensesOf(db, d),
    closing: get<NonNullable<CashDay['closing']>>(
      `SELECT k.opening_cents openingCents, k.expected_cents expectedCents, k.counted_cents countedCents, k.note, k.created_at createdAt, u.name author
       FROM cash_closings k JOIN users u ON u.id = k.user_id WHERE k.day = ?`, d) ?? null,
  });
  api.get('/admin/cash/:day', (c) => c.json(cashDay(day.parse(c.req.param('day')))));
  api.post('/admin/cash/:day/closing', async (c) => {
    const d = day.parse(c.req.param('day'));
    const v = await body(c, z.object({ openingCents: cents, countedCents: cents, note: text(500).default('') }));
    if (d > localDay()) fail(400, 'Este dia ainda não chegou.');
    transaction(db, () => {
      const current = cashDay(d);
      if (current.closing) fail(409, 'Este dia já foi fechado.');
      const expected = v.openingCents + cashTotals(current, 'cash').balance;
      run('INSERT INTO cash_closings (day, user_id, opening_cents, expected_cents, counted_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        d, c.var.user.id, v.openingCents, expected, v.countedCents, v.note, now());
      audit(c.var.user.id, 'money', `Caixa de ${br(d)} fechado: ${money(v.countedCents)} contados, ${money(expected)} esperados`);
    });
    return c.json(cashDay(d), 201);
  });
  api.delete('/admin/cash/:day/closing', (c) => {
    const d = day.parse(c.req.param('day'));
    if (run('DELETE FROM cash_closings WHERE day = ?', d).changes) audit(c.var.user.id, 'money', `Caixa de ${br(d)} reaberto`);
    return c.json(cashDay(d));
  });

  registerExpenseRoutes(api, db, audit, cashDay);

  // ---------- Relatórios ----------
  api.get('/admin/reports', (c) => {
    const { from, to } = periodSchema.parse(c.req.query());
    return c.json(buildReport(from, to));
  });
  function buildReport(from: string, to: string): Report {
    const range = [dayStart(from), dayStart(addDays(to, 1))] as const;
    const delivered = "o.status = 'delivered' AND o.delivered_at >= ? AND o.delivered_at < ?";
    const itemSum = (column: string) => `COALESCE(SUM((SELECT SUM(quantity * ${column}) FROM order_items WHERE order_id = o.id)), 0)`;
    const count = (where: string) => get<{ n: number }>(`SELECT COUNT(*) n FROM orders o WHERE ${where}`, ...range)!.n;
    const totals = get<Pick<Report, 'delivered' | 'billedCents' | 'partsCostCents' | 'averageDays'>>(
      `SELECT COUNT(*) delivered, ${itemSum('unit_cents')} billedCents, ${itemSum('cost_cents')} partsCostCents,
       AVG(julianday(o.delivered_at) - julianday(o.created_at)) averageDays
       FROM orders o WHERE ${delivered} AND o.quote_status <> 'rejected'`, ...range)!;
    return {
      ...totals,
      feesCents: get<{ n: number }>(`SELECT COALESCE(SUM(o.diagnostic_fee_cents), 0) n FROM orders o
        WHERE ${delivered} AND o.quote_status = 'rejected'`, ...range)!.n,
      received: all(`SELECT method, SUM(cents) cents FROM (
          SELECT method, CASE kind WHEN 'refund' THEN -amount_cents ELSE amount_cents END cents FROM payments WHERE voided_at IS NULL AND day BETWEEN ? AND ?
          UNION ALL SELECT p.method, p.amount_cents FROM sales s JOIN sale_payments p ON p.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?
        ) GROUP BY method`, from, to, from, to),
      cardFeesCents: get<{ n: number }>(`SELECT COALESCE((SELECT SUM(fee_cents) FROM payments WHERE voided_at IS NULL AND day BETWEEN ? AND ?), 0)
        + COALESCE((SELECT SUM(p.fee_cents) FROM sales s JOIN sale_payments p ON p.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?), 0) n`, from, to, from, to)!.n,
      ...get<Pick<Report, 'sales' | 'salesCents' | 'salesCostCents'>>(`SELECT COUNT(DISTINCT s.id) sales, COALESCE(SUM(i.quantity * i.unit_cents), 0) salesCents,
        COALESCE(SUM(i.quantity * i.cost_cents), 0) salesCostCents FROM sales s JOIN sale_items i ON i.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?`, from, to)!,
      expenses: all('SELECT kind, SUM(amount_cents) cents FROM expenses WHERE voided_at IS NULL AND day BETWEEN ? AND ? GROUP BY kind', from, to),
      opened: count('o.created_at >= ? AND o.created_at < ?'),
      approved: count("o.quote_status = 'approved' AND o.quote_decided_at >= ? AND o.quote_decided_at < ?"),
      rejected: count("o.quote_status = 'rejected' AND o.quote_decided_at >= ? AND o.quote_decided_at < ?"),
      warranties: count('o.warranty_of IS NOT NULL AND o.created_at >= ? AND o.created_at < ?'),
      technicians: all(`SELECT COALESCE(u.name, 'Sem responsável') name, COUNT(*) delivered, ${itemSum('unit_cents')} billedCents, COALESCE(SUM(o.commission_cents), 0) commissionCents
        FROM orders o LEFT JOIN users u ON u.id = o.technician_id WHERE ${delivered} AND o.quote_status <> 'rejected'
        GROUP BY o.technician_id ORDER BY billedCents DESC`, ...range),
    };
  }
  return buildReport;
}

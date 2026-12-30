/** Estoque, pagamentos, caixa e relatórios. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  BILL_WARNING_DAYS, can, cardFee, type CashDay, type CashMovement, CASH_MOVEMENT_LABEL, cashTotals, movedCents, type Dashboard, type DashboardOrder, type DashboardPart, type OpenBalance, dueCents, type Item, methodText, METHODS, money, type OrderDetail, type Part, type Payment, QUOTE_WAIT_DAYS, type QuoteStatus,
  type Report, type Shop, orderTotal, signedCents, type Status, type StockMovement, type User,
} from '../shared/domain.ts';
import { internalCode } from '../shared/barcode.ts';
import { requires } from './access.ts';
import { appointmentsOf } from './appointments.ts';
import { type Audit, describeChanges } from './audit.ts';
import { openBills } from './bills.ts';
import { cardInstallments, openInstallments, receiptsOf } from './credit.ts';
import type { Customers } from './customers.ts';
import { transaction } from './db.ts';
import { forgottenOrders } from './followup.ts';
import { checkCode } from './inventory.ts';
import { expensesOf, isDayClosed, readReturns, registerExpenseRoutes, registerSalesRoutes, salesOf, yesNo } from './sales.ts';
import { profitReport } from './profit.ts';
import { outsideCount } from './outside.ts';
import { messageQueue } from './queue.ts';
import { reservations } from './shopping.ts';
import { moveStock, receiveStock } from './stock.ts';
import { addDays, body, cents, dayStart, fail, idParam, localDay, now, queries, required, text } from './http.ts';

type Env = { Variables: { user: User } };
interface OrderState { discountBps: number; discountCents: number; id: number; status: Status; quoteStatus: QuoteStatus; diagnosticFeeCents: number }
interface Deps {
  orderRow: (id: number) => OrderState;
  orderDetail: (id: number) => OrderDetail;
  itemsOf: (id: number) => Item[];
  summary: string;
  audit: Audit;
  shop: () => Shop;
  customers: Customers;
  addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void;
}

const PAYMENT = `SELECT p.id, p.order_id orderId, p.kind, p.method, p.installments, p.amount_cents amountCents, p.day, p.created_at createdAt,
  p.voided_at IS NOT NULL voided, u.name author FROM payments p JOIN users u ON u.id = p.user_id`;
const PART = `SELECT id, name, sku, quantity, min_quantity minQuantity, cost_cents costCents, price_cents priceCents, active, supplier, fits FROM parts`;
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
export function syncStock(db: DatabaseSync, order: Pick<OrderState, 'id' | 'status' | 'quoteStatus'>, items: Item[], userId: number) {
  const { all, get, run } = queries(db);
  // Ao parar para esperar outra peça, o que já foi usado continua no aparelho.
  if (order.status === 'waiting_part') return;
  const wanted = new Map<number, number>();
  if (['repairing', 'ready', 'delivered'].includes(order.status) && order.quoteStatus !== 'rejected')
    for (const i of items) if (i.partId && i.chosen) wanted.set(i.partId, (wanted.get(i.partId) ?? 0) + i.quantity);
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
  return queries(db).all<Omit<OpenBalance, 'billed'> & OrderState & { total: number; paid: number; billingDays: number | null }>(
    `SELECT o.id, o.token, o.status, o.quote_status quoteStatus, o.diagnostic_fee_cents diagnosticFeeCents, o.device_type deviceType, o.brand, o.model,
      c.id customerId, c.name customerName, c.phone customerPhone, c.billing_days billingDays, o.company_invoice_id invoiceId,
      COALESCE(o.delivered_at, (SELECT MAX(created_at) FROM order_events WHERE order_id = o.id AND message = 'Cancelado'), o.created_at) closedAt,
      (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id) total,
      (SELECT COALESCE(SUM(CASE kind WHEN 'refund' THEN -amount_cents ELSE amount_cents END), 0) FROM payments WHERE order_id = o.id AND voided_at IS NULL) paid
     FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status IN ('delivered', 'canceled') ORDER BY closedAt, o.id`)
    .map(({ total, paid, quoteStatus, diagnosticFeeCents, billingDays, ...o }) => ({ ...o, billed: billingDays !== null || o.invoiceId !== null, balanceCents: dueCents({ status: o.status, quoteStatus, diagnosticFeeCents }, total) - paid }))
    .filter((o) => o.balanceCents !== 0);
}

export function registerStaffRoutes(api: Hono<Env>, db: DatabaseSync, { orderRow, orderDetail, itemsOf, summary, addEvent, audit, shop, customers }: Deps) {
  const { all, get, run } = queries(db);
  const isClosed = (d: string) => isDayClosed(db, d);
  registerSalesRoutes(api, db, { audit, shop, customers });

  // ---------- Painel do dia ----------
  api.get('/dashboard', (c) => {
    const today = localDay();
    const orders = <T = DashboardOrder>(since: string, where: string, ...args: string[]) =>
      all<T>(`${summary.replace('SELECT ', `SELECT o.token, ${since} since, `)} WHERE ${where} ORDER BY since, o.id LIMIT 50`, ...args);
    const debts = openBalances(db).filter((o) => o.balanceCents > 0);
    const installments = openInstallments(db);
    // Quem espera peça tem um grupo próprio, que mostra o motivo da espera.
    const working = "o.status NOT IN ('waiting_part', 'ready', 'delivered', 'canceled')";
    const soon = c.var.user.role === 'admin' ? openBills(db).filter((b) => b.due <= addDays(today, BILL_WARNING_DAYS)) : null;
    const result: Dashboard = {
      outside: outsideCount(db),
      appointments: appointmentsOf(db, "a.status = 'open' AND a.day <= ? ORDER BY a.day, a.time, a.id LIMIT 50", today),
      queue: messageQueue(db, summary).length,
      forgotten: forgottenOrders(db, summary).length,
      bills: soon && { count: soon.length, cents: soon.reduce((n, b) => n + b.amountCents, 0), late: soon.filter((b) => b.due < today).length },
      debts: { count: debts.length + installments.length, cents: debts.reduce((n, o) => n + o.balanceCents, 0) + installments.reduce((n, i) => n + i.openCents, 0) },
      parts: orders<DashboardPart>('o.part_description partDescription, o.part_supplier partSupplier, o.part_eta', "o.status = 'waiting_part'"),
      late: orders('o.due_date', `${working} AND o.due_date < ?`, today),
      today: orders('o.due_date', `${working} AND o.due_date = ?`, today),
      // Também entram os que vencem hoje ou já venceram, mesmo enviados há pouco.
      waiting: orders('COALESCE(o.quote_sent_at, o.created_at)', "o.status = 'awaiting_approval' AND (COALESCE(o.quote_sent_at, o.created_at) < ? OR o.quote_until <= ?)", dayStart(addDays(today, 1 - QUOTE_WAIT_DAYS)), today),
      ready: orders('COALESCE(o.ready_at, o.created_at)', "o.status = 'ready'"),
      lowParts: all('SELECT id, name, quantity, min_quantity minQuantity FROM parts WHERE active = 1 AND quantity <= min_quantity ORDER BY quantity, name COLLATE NOCASE LIMIT 50'),
    };
    return c.json(result);
  });

  // ---------- Pagamentos ----------
  api.post('/orders/:id/payments', async (c) => {
    const v = await body(c, z.object({
      kind: z.enum(['payment', 'refund']), method: z.enum(METHODS), installments: cardInstallments, amountCents: cents.min(1, 'Informe um valor maior que zero.'),
    }));
    if (v.kind === 'refund') requires(c, 'refund');
    const id = idParam(c);
    transaction(db, () => {
      const order = orderRow(id);
      const today = localDay();
      if (isClosed(today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      const paid = paidCents(paymentsOf(db, id));
      const balance = dueCents(order, orderTotal({ ...order, items: itemsOf(id) })) - paid;
      if (v.kind === 'payment' && v.amountCents > balance)
        fail(409, balance > 0 ? `O valor passa do saldo em aberto, que é ${money(balance)}.` : 'Esta ordem não tem saldo em aberto. Monte o orçamento antes de receber.');
      if (v.kind === 'refund' && v.amountCents > paid) fail(409, `Só é possível devolver o que foi pago: ${money(paid)}.`);
      const installments = v.method === 'credit' ? v.installments : 1;
      run('INSERT INTO payments (order_id, user_id, kind, method, installments, amount_cents, fee_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        // Na devolução a operadora também desfaz a taxa.
        id, c.var.user.id, v.kind, v.method, installments, v.amountCents, cardFee(shop(), v.method, v.amountCents, installments) * (v.kind === 'refund' ? -1 : 1), today, now());
      addEvent(id, c.var.user.id, `${v.kind === 'payment' ? 'Pagamento' : 'Devolução'} de ${money(v.amountCents)}, ${methodText({ method: v.method, installments })}`, false);
    });
    return c.json(orderDetail(id), 201);
  });
  api.post('/orders/:id/payments/:payment/void', (c) => {
    requires(c, 'refund');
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
    name: required(200), sku: text(60).default(''), minQuantity: z.int().min(0).max(99999), costCents: cents, priceCents: cents, active: z.boolean().default(true), supplier: text(200).default(''), fits: text(1000).default(''),
  });
  const quantity = z.int().min(-99999).max(99999);

  api.get('/parts', (c) => {
    const held = new Map<number, number>();
    for (const r of reservations(db)) held.set(r.partId, (held.get(r.partId) ?? 0) + r.covered);
    return c.json(all<Part>(`${PART} ORDER BY active DESC, name COLLATE NOCASE`).map((p) => ({ ...p, active: Boolean(p.active), reserved: held.get(p.id) ?? 0 })));
  });
  api.post('/parts', async (c) => {
    requires(c, 'stock');
    const v = await body(c, partSchema.extend({ quantity: quantity.min(0) }));
    if (v.costCents || v.priceCents) requires(c, 'prices');
    checkCode(db, v.sku);
    const id = transaction(db, () => {
      const partId = Number(run('INSERT INTO parts (name, sku, quantity, min_quantity, cost_cents, price_cents, supplier, fits) VALUES (?, ?, 0, ?, ?, ?, ?, ?)',
        v.name, v.sku, v.minQuantity, v.costCents, v.priceCents, v.supplier, v.fits).lastInsertRowid);
      if (v.quantity) moveStock(db, partId, c.var.user.id, v.quantity, 'Estoque inicial');
      return partId;
    });
    return c.json({ id }, 201);
  });
  /** Reajuste em lote. `from` é o preço que a pessoa viu, para não passar por cima de outra mudança. */
  api.put('/parts/prices', async (c) => {
    requires(c, 'prices');
    const v = await body(c, z.object({ rule: required(200), items: z.array(z.object({ id: z.int(), from: cents, to: cents })).min(1, 'Escolha pelo menos uma peça.').max(1000) }));
    transaction(db, () => {
      const lines = v.items.map(({ id, from, to }) => {
        const part = get<{ name: string; price: number }>('SELECT name, price_cents price FROM parts WHERE id = ?', id) ?? fail(404, 'Peça não encontrada.');
        if (part.price !== from) fail(409, `O preço de ${part.name} mudou enquanto você conferia. Atualize a página e confira de novo.`);
        run('UPDATE parts SET price_cents = ? WHERE id = ?', to, id);
        return `${part.name}: de ${money(from)} para ${money(to)}`;
      });
      const shown = lines.slice(0, 50).join('; ');
      audit(c.var.user.id, 'stock', `Reajuste de ${lines.length} ${lines.length === 1 ? 'preço' : 'preços'} (${v.rule}). ${shown}${lines.length > 50 ? `; e mais ${lines.length - 50}` : ''}`);
    });
    return c.json({ ok: true });
  });
  api.put('/parts/:id', async (c) => {
    const v = await body(c, partSchema.extend({ fits: text(1000).optional() }));
    if (!can(c.var.user, 'stock')) requires(c, 'prices');
    const row = get<Omit<Part, 'id' | 'quantity' | 'reserved' | 'fits'>>('SELECT name, sku, min_quantity minQuantity, cost_cents costCents, price_cents priceCents, active, supplier FROM parts WHERE id = ?', idParam(c)) ?? fail(404, 'Peça não encontrada.');
    const before = { ...row, active: Boolean(row.active) };
    if (before.costCents !== v.costCents || before.priceCents !== v.priceCents) requires(c, 'prices');
    // Repetições antigas não impedem de mudar o preço ou o nome.
    if (v.active && (before.sku !== v.sku || !before.active)) checkCode(db, v.sku, idParam(c));
    run('UPDATE parts SET name = ?, sku = ?, min_quantity = ?, cost_cents = ?, price_cents = ?, active = ?, supplier = ?, fits = COALESCE(?, fits) WHERE id = ?',
      v.name, v.sku, v.minQuantity, v.costCents, v.priceCents, v.active ? 1 : 0, v.supplier, v.fits ?? null, idParam(c));
    const changed = describeChanges(before, v, { name: ['Nome'], sku: ['Código'], costCents: ['Custo', money], priceCents: ['Preço', money], minQuantity: ['Aviso de reposição'], active: ['Em uso', yesNo] });
    if (changed) audit(c.var.user.id, 'stock', `${before.name}: ${changed}`);
    return c.json({ ok: true });
  });
  /** Entrada de várias peças de uma vez, como na conferência de uma compra com o leitor de código. */
  api.post('/parts/entries', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({
      reason: required(200),
      items: z.array(z.object({ partId: z.int(), quantity: z.int().min(1, 'Quantidade inválida.').max(9999) })).min(1, 'Adicione pelo menos uma peça.').max(200),
    }));
    transaction(db, () => {
      for (const item of v.items) receiveStock(db, item.partId, c.var.user.id, item.quantity, v.reason);
    });
    return c.json({ ok: true }, 201);
  });
  /** Dá um código da loja às peças que vieram sem código de barras, para a etiqueta poder ser lida. */
  api.post('/parts/codes', async (c) => {
    requires(c, 'stock');
    const { ids } = await body(c, z.object({ ids: z.array(z.int()).min(1).max(500) }));
    transaction(db, () => {
      for (const id of ids) {
        const code = internalCode(id);
        checkCode(db, code, id);
        run("UPDATE parts SET sku = ? WHERE id = ? AND sku = ''", code, id);
      }
    });
    return c.json({ ok: true });
  });
  api.get('/parts/:id/movements', (c) => c.json(all<StockMovement>(
    `SELECT m.id, m.order_id orderId, m.delta, m.reason, m.created_at createdAt, u.name author
     FROM stock_movements m JOIN users u ON u.id = m.user_id WHERE m.part_id = ? ORDER BY m.id DESC LIMIT 50`, idParam(c))));
  api.post('/parts/:id/movements', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({ delta: quantity.refine((n) => n !== 0, 'Informe a quantidade.'), reason: required(200) }));
    const id = idParam(c);
    transaction(db, () => (v.delta > 0 ? receiveStock : moveStock)(db, id, c.var.user.id, v.delta, v.reason));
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
    returns: readReturns(db, 'r.day = ?', d),
    expenses: expensesOf(db, d),
    receipts: receiptsOf(db, 'p.day = ?', d),
    movements: all<CashMovement>(`SELECT m.id, m.kind, m.reason, m.amount_cents amountCents, m.created_at createdAt, m.voided_at IS NOT NULL voided, u.name author
      FROM cash_movements m JOIN users u ON u.id = m.user_id WHERE m.day = ? ORDER BY m.id`, d).map((m) => ({ ...m, voided: Boolean(m.voided) })),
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
      const expected = v.openingCents + cashTotals(current, 'cash').balance + movedCents(current.movements);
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

  /** Só o dia de hoje: a gaveta de um dia que passou já foi contada. */
  api.post('/admin/cash/:day/movements', async (c) => {
    const d = day.parse(c.req.param('day'));
    const v = await body(c, z.object({ kind: z.enum(['in', 'out']), reason: required(200), amountCents: cents.min(1, 'Informe um valor maior que zero.') }));
    transaction(db, () => {
      if (d !== localDay()) fail(409, 'Sangria e reforço são lançados no dia em que acontecem.');
      if (isDayClosed(db, d)) fail(409, 'O caixa deste dia está fechado. Reabra-o para mudar a gaveta.');
      run('INSERT INTO cash_movements (user_id, kind, reason, amount_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?)', c.var.user.id, v.kind, v.reason, v.amountCents, d, now());
      audit(c.var.user.id, 'money', `${CASH_MOVEMENT_LABEL[v.kind]} de ${money(v.amountCents)}: ${v.reason}`);
    });
    return c.json(cashDay(d), 201);
  });
  api.post('/admin/cash/:day/movements/:id/void', (c) => {
    const d = day.parse(c.req.param('day'));
    transaction(db, () => {
      if (isDayClosed(db, d)) fail(409, 'O caixa deste dia está fechado. Reabra-o para mudar a gaveta.');
      const m = cashDay(d).movements.find((x) => x.id === idParam(c)) ?? fail(404, 'Lançamento não encontrado.');
      if (m.voided) fail(409, 'Este lançamento já foi cancelado.');
      run('UPDATE cash_movements SET voided_at = ? WHERE id = ?', now(), m.id);
      audit(c.var.user.id, 'money', `${CASH_MOVEMENT_LABEL[m.kind]} de ${money(m.amountCents)} cancelado: ${m.reason}`);
    });
    return c.json(cashDay(d));
  });
  registerExpenseRoutes(api, db, audit, cashDay);

  // ---------- Relatórios ----------
  api.get('/admin/reports', (c) => {
    const { from, to } = periodSchema.parse(c.req.query());
    return c.json(buildReport(from, to));
  });
  api.get('/admin/profit', (c) => {
    const { from, to } = periodSchema.parse(c.req.query());
    return c.json(profitReport(db, from, to));
  });
  function buildReport(from: string, to: string): Report {
    // A devolução diminui a venda no dia em que acontece. Produto com defeito não volta ao estoque, então o custo dele fica com a loja.
    const back = get<{ value: number; cost: number }>(`SELECT COALESCE(SUM(ri.quantity * i.unit_cents - ri.discount_cents), 0) value, COALESCE(SUM(ri.quantity * i.cost_cents * ri.restock), 0) cost
      FROM sale_returns r JOIN sale_return_items ri ON ri.return_id = r.id JOIN sale_items i ON i.id = ri.sale_item_id WHERE r.voided_at IS NULL AND r.day BETWEEN ? AND ?`, from, to)!;
    const sold = get<Pick<Report, 'sales' | 'salesCents' | 'salesCostCents'>>(`SELECT COUNT(DISTINCT s.id) sales, COALESCE(SUM(i.quantity * i.unit_cents - i.discount_cents), 0) salesCents,
      COALESCE(SUM(i.quantity * i.cost_cents), 0) salesCostCents FROM sales s JOIN sale_items i ON i.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?`, from, to)!;
    const range = [dayStart(from), dayStart(addDays(to, 1))] as const;
    const delivered = "o.status = 'delivered' AND o.delivered_at >= ? AND o.delivered_at < ?";
    const itemSum = (column: string) => `COALESCE(SUM((SELECT SUM(${column}) FROM order_lines WHERE order_id = o.id)), 0)`;
    const count = (where: string) => get<{ n: number }>(`SELECT COUNT(*) n FROM orders o WHERE ${where}`, ...range)!.n;
    const totals = get<Pick<Report, 'delivered' | 'billedCents' | 'partsCostCents' | 'averageDays'>>(
      `SELECT COUNT(*) delivered, ${itemSum('total_cents')} billedCents, ${itemSum('quantity * cost_cents')} partsCostCents,
       AVG(julianday(o.delivered_at) - julianday(o.created_at)) averageDays
       FROM orders o WHERE ${delivered} AND o.quote_status <> 'rejected'`, ...range)!;
    return {
      ...totals,
      feesCents: get<{ n: number }>(`SELECT COALESCE(SUM(o.diagnostic_fee_cents), 0) n FROM orders o
        WHERE ${delivered} AND o.quote_status = 'rejected'`, ...range)!.n,
      received: all(`SELECT method, SUM(cents) cents FROM (
          SELECT method, CASE kind WHEN 'refund' THEN -amount_cents ELSE amount_cents END cents FROM payments WHERE voided_at IS NULL AND day BETWEEN ? AND ?
          UNION ALL SELECT p.method, p.amount_cents FROM sales s JOIN sale_payments p ON p.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?
          UNION ALL SELECT method, -amount_cents FROM sale_returns WHERE voided_at IS NULL AND method IS NOT NULL AND day BETWEEN ? AND ?
          UNION ALL SELECT method, amount_cents FROM installment_payments WHERE voided_at IS NULL AND return_id IS NULL AND day BETWEEN ? AND ?
        ) GROUP BY method`, from, to, from, to, from, to, from, to),
      cardFeesCents: get<{ n: number }>(`SELECT COALESCE((SELECT SUM(fee_cents) FROM payments WHERE voided_at IS NULL AND day BETWEEN ? AND ?), 0)
        + COALESCE((SELECT SUM(p.fee_cents) FROM sales s JOIN sale_payments p ON p.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?), 0)
        + COALESCE((SELECT SUM(fee_cents) FROM sale_returns WHERE voided_at IS NULL AND day BETWEEN ? AND ?), 0)
        + COALESCE((SELECT SUM(fee_cents) FROM installment_payments WHERE voided_at IS NULL AND day BETWEEN ? AND ?), 0) n`, from, to, from, to, from, to, from, to)!.n,
      sales: sold.sales, salesCents: sold.salesCents - back.value, salesCostCents: sold.salesCostCents - back.cost,
      expenses: all('SELECT kind, SUM(amount_cents) cents FROM expenses WHERE voided_at IS NULL AND day BETWEEN ? AND ? GROUP BY kind', from, to),
      outsourcedCents: get<{ n: number }>('SELECT COALESCE(SUM(cost_cents), 0) n FROM outsourced WHERE canceled_at IS NULL AND returned_day BETWEEN ? AND ?', from, to)!.n,
      // A peça de uma ordem ou venda já conta no custo dela. Aqui entra só a que saiu direto do estoque por defeito.
      defectCents: get<{ n: number }>('SELECT COALESCE(SUM(quantity * cost_cents), 0) n FROM claims WHERE canceled_at IS NULL AND from_stock = 1 AND day BETWEEN ? AND ?', from, to)!.n,
      recoveredCents: get<{ n: number }>('SELECT COALESCE(SUM(recovered_cents), 0) n FROM claims WHERE canceled_at IS NULL AND resolved_day BETWEEN ? AND ?', from, to)!.n,
      discounts: all(`SELECT u.name, SUM(cents) cents FROM (
          SELECT o.discount_user_id id, i.discount_cents cents FROM orders o JOIN order_lines i ON i.order_id = o.id WHERE ${delivered} AND o.quote_status <> 'rejected'
          UNION ALL SELECT s.user_id, i.discount_cents FROM sales s JOIN sale_items i ON i.sale_id = s.id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?
        ) d JOIN users u ON u.id = d.id WHERE cents > 0 GROUP BY u.id ORDER BY cents DESC`, ...range, from, to),
      opened: count('o.created_at >= ? AND o.created_at < ?'),
      approved: count("o.quote_status = 'approved' AND o.quote_decided_at >= ? AND o.quote_decided_at < ?"),
      rejected: count("o.quote_status = 'rejected' AND o.quote_decided_at >= ? AND o.quote_decided_at < ?"),
      warranties: count('o.warranty_of IS NOT NULL AND o.created_at >= ? AND o.created_at < ?'),
      technicians: all(`SELECT COALESCE(u.name, 'Sem responsável') name, COUNT(*) delivered, ${itemSum('total_cents')} billedCents, COALESCE(SUM(o.commission_cents), 0) commissionCents
        FROM orders o LEFT JOIN users u ON u.id = o.technician_id WHERE ${delivered} AND o.quote_status <> 'rejected'
        GROUP BY o.technician_id ORDER BY billedCents DESC`, ...range),
    };
  }
  return buildReport;
}

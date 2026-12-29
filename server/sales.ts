/** Venda de balcão, serviços com preço pronto e despesas. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  can, cardFee, discountLimit, type Expense, MAX_SALE_INSTALLMENTS, type ExpenseKind, MANUAL_EXPENSE_KINDS, METHODS, type Method, money, type Sale, type SaleDetail, type SaleItem, type SaleList, type SalePayment, type SaleReturn, type Service, type Shop, returnCents, spreadCents, totalCents, type User,
} from '../shared/domain.ts';
import { requires } from './access.ts';
import { type Audit, describeChanges } from './audit.ts';
import { abateInstallments, cardInstallments, installmentsOf, owedOf, receiptsOf, registerCreditRoutes } from './credit.ts';
import { customerChoice, type Customers } from './customers.ts';
import { transaction } from './db.ts';
import { addDays, body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';
import { cancelReturnedClaims, claimReturned } from './outside.ts';
import { checkFree } from './shopping.ts';
import { moveStock } from './stock.ts';

type Env = { Variables: { user: User } };
const PAGE = 50;
const day = z.iso.date('Data inválida.');
export const yesNo = (value: boolean) => (value ? 'sim' : 'não');
const SALE = `SELECT s.id, s.day, s.note, s.created_at createdAt, s.voided_at IS NOT NULL voided, u.name author,
  s.customer_id customerId, c.name customerName, c.phone customerPhone, s.warranty_until warrantyUntil, s.credit_cents creditCents
  FROM sales s JOIN users u ON u.id = s.user_id LEFT JOIN customers c ON c.id = s.customer_id`;
export const percentText = (bps: number) => `${(bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const DAY_CLOSED = 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.';

export const isDayClosed = (db: DatabaseSync, d: string) => queries(db).get('SELECT 1 FROM cash_closings WHERE day = ?', d) !== undefined;
type Args = (string | number)[];
export function readSales(db: DatabaseSync, where: string, ...args: Args): Sale[] {
  const { all } = queries(db);
  return all<Omit<Sale, 'items' | 'payments' | 'totalCents' | 'discountCents' | 'installments' | 'owedCents'>>(`${SALE} WHERE ${where}`, ...args).map((s) => {
    const items = all<SaleItem>(`SELECT i.id, i.description, i.quantity, i.unit_cents unitCents, i.discount_cents discountCents, i.part_id partId, i.device_id deviceId,
      (SELECT COALESCE(SUM(ri.quantity), 0) FROM sale_return_items ri JOIN sale_returns r ON r.id = ri.return_id WHERE ri.sale_item_id = i.id AND r.voided_at IS NULL) returned
      FROM sale_items i WHERE i.sale_id = ? ORDER BY i.id`, s.id);
    const payments = all<SalePayment>('SELECT method, installments, amount_cents amountCents FROM sale_payments WHERE sale_id = ? ORDER BY id', s.id);
    const installments = installmentsOf(db, s.id);
    const discountCents = items.reduce((n, i) => n + i.discountCents, 0);
    return { ...s, voided: Boolean(s.voided), payments, items, totalCents: totalCents(items) - discountCents, discountCents, installments, owedCents: s.voided ? 0 : owedOf(installments) };
  });
}
export const salesOf = (db: DatabaseSync, d: string) => readSales(db, 's.day = ? ORDER BY s.id', d);
export function readReturns(db: DatabaseSync, where: string, ...args: Args): SaleReturn[] {
  const { all } = queries(db);
  return all<Omit<SaleReturn, 'items' | 'valueCents'>>(`SELECT r.id, r.sale_id saleId, r.exchange_sale_id exchangeSaleId, r.day, r.reason, r.method, r.amount_cents amountCents, r.created_at createdAt,
      (SELECT COALESCE(SUM(amount_cents), 0) FROM installment_payments WHERE return_id = r.id) abatedCents,
      r.voided_at IS NOT NULL voided, u.name author FROM sale_returns r JOIN users u ON u.id = r.user_id WHERE ${where} ORDER BY r.id`, ...args).map((r) => {
    const items = all<SaleReturn['items'][number]>(`SELECT i.description, ri.quantity, ri.quantity * i.unit_cents - ri.discount_cents valueCents, ri.restock FROM sale_return_items ri JOIN sale_items i ON i.id = ri.sale_item_id
      WHERE ri.return_id = ? ORDER BY i.id`, r.id).map((i) => ({ ...i, restock: Boolean(i.restock) }));
    return { ...r, voided: Boolean(r.voided), items, valueCents: items.reduce((n, i) => n + i.valueCents, 0) };
  });
}
export const expensesOf = (db: DatabaseSync, d: string) => queries(db).all<Expense>(
  `SELECT e.id, e.day, e.kind, e.description, e.method, e.amount_cents amountCents, e.created_at createdAt, e.voided_at IS NOT NULL voided, u.name author
   FROM expenses e JOIN users u ON u.id = e.user_id WHERE e.day = ? ORDER BY e.id`, d).map((e) => ({ ...e, voided: Boolean(e.voided) }));
export const addExpense = (db: DatabaseSync, userId: number, e: { kind: ExpenseKind; description: string; method: Method; amountCents: number; day: string }) =>
  Number(queries(db).run('INSERT INTO expenses (user_id, kind, description, method, amount_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', userId, e.kind, e.description, e.method, e.amountCents, e.day, now()).lastInsertRowid);

const returnSchema = z.object({
  items: z.array(z.object({ itemId: z.int(), quantity: z.int().min(1, 'Quantidade inválida.').max(9999), restock: z.boolean() })).min(1, 'Escolha o que está voltando.').max(100),
  reason: text(200).default(''), method: z.enum(METHODS).nullable().default(null),
});
interface Deps { audit: Audit; shop: () => Shop; customers: Customers }

export function registerSalesRoutes(api: Hono<Env>, db: DatabaseSync, { audit, shop, customers }: Deps) {
  const { all, get, run } = queries(db);
  const findSale = (id: number) => readSales(db, 's.id = ?', id)[0] ?? fail(404, 'Venda não encontrada.');
  const openDay = () => { const today = localDay(); return isDayClosed(db, today) ? fail(409, DAY_CLOSED) : today; };
  const detail = (id: number): SaleDetail => ({ ...findSale(id), returns: readReturns(db, 'r.sale_id = ?', id), receipts: receiptsOf(db, 'i.sale_id = ?', id),
    exchangeOf: get<{ id: number }>('SELECT sale_id id FROM sale_returns WHERE exchange_sale_id = ? AND voided_at IS NULL', id)?.id ?? null });

  /** Registra o que voltou e devolve o valor, já sem o que o cliente ainda devia. Quem chama decide quanto vira dinheiro e quanto vira crédito. */
  function takeBack(saleId: number, v: z.infer<typeof returnSchema>, userId: number, today: string) {
    const sale = findSale(saleId);
    if (sale.voided) fail(409, 'Esta venda foi cancelada.');
    if (new Set(v.items.map((i) => i.itemId)).size !== v.items.length) fail(400, 'Há um produto repetido na devolução.');
    const id = Number(run('INSERT INTO sale_returns (sale_id, user_id, reason, amount_cents, day, created_at) VALUES (?, ?, ?, 0, ?, ?)', saleId, userId, v.reason, today, now()).lastInsertRowid);
    let value = 0;
    for (const back of v.items) {
      const item = sale.items.find((i) => i.id === back.itemId) ?? fail(400, 'Este produto não é desta venda.');
      const left = item.quantity - item.returned;
      if (back.quantity > left) fail(409, left ? `${item.description}: só dá para devolver ${left}.` : `${item.description} já foi devolvido.`);
      // Um aparelho usado sempre volta para a loja, mesmo com defeito.
      const restock = back.restock || item.deviceId !== null;
      // Só volta o que o cliente pagou, já sem a parte do desconto.
      const paid = returnCents(item, back.quantity);
      run('INSERT INTO sale_return_items (return_id, sale_item_id, quantity, restock, discount_cents) VALUES (?, ?, ?, ?, ?)', id, item.id, back.quantity, restock ? 1 : 0, back.quantity * item.unitCents - paid);
      if (!restock && item.partId !== null) claimReturned(db, userId, id, item.partId, back.quantity, v.reason);
      if (restock && item.partId !== null) moveStock(db, item.partId, userId, back.quantity, `Devolução da venda ${saleId}`);
      if (item.deviceId !== null) run('UPDATE used_devices SET sale_id = NULL WHERE id = ?', item.deviceId);
      value += paid;
    }
    return { id, value, free: value - abateInstallments(db, saleId, id, value, userId) };
  }
  function payBack(returnId: number, amount: number, method: Method | null, exchangeSaleId: number | null) {
    if (amount > 0 && !method) fail(400, 'Escolha como o dinheiro vai ser devolvido.');
    // A operadora desfaz a taxa que cobrou, que depende das parcelas do pagamento original.
    const parcels = method === 'credit' ? get<{ n: number }>("SELECT p.installments n FROM sale_payments p JOIN sale_returns r ON r.sale_id = p.sale_id WHERE r.id = ? AND p.method = 'credit'", returnId)?.n : 1;
    run('UPDATE sale_returns SET amount_cents = ?, method = ?, fee_cents = ?, exchange_sale_id = ? WHERE id = ?',
      amount, amount ? method : null, amount ? -cardFee(shop(), method!, amount, parcels) : 0, exchangeSaleId, returnId);
  }
  function undoReturn(id: number, userId: number) {
    const { saleId } = get<{ saleId: number }>('SELECT sale_id saleId FROM sale_returns WHERE id = ?', id)!;
    cancelReturnedClaims(db, id);
    for (const i of all<{ partId: number | null; deviceId: number | null; quantity: number; restock: number }>(
      'SELECT i.part_id partId, i.device_id deviceId, ri.quantity, ri.restock FROM sale_return_items ri JOIN sale_items i ON i.id = ri.sale_item_id WHERE ri.return_id = ?', id)) {
      if (i.restock && i.partId !== null) moveStock(db, i.partId, userId, -i.quantity, `Devolução da venda ${saleId} cancelada`);
      if (i.deviceId !== null && !run('UPDATE used_devices SET sale_id = ? WHERE id = ? AND sale_id IS NULL', saleId, i.deviceId).changes) fail(409, 'O aparelho devolvido já foi vendido de novo.');
    }
    run('UPDATE sale_returns SET voided_at = ? WHERE id = ?', now(), id);
    run('UPDATE installment_payments SET voided_at = ? WHERE return_id = ?', now(), id);
    audit(userId, 'money', `Devolução da venda ${saleId} cancelada`);
  }

  registerCreditRoutes(api, db, { audit, shop, detail });
  api.get('/sales', (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    const offset = Math.max(0, Math.trunc(Number(c.req.query('offset')) || 0));
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.replace(/\D/g, '');
    const rows = readSales(db, `? = '' OR s.id = ? OR c.name LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM sale_items WHERE sale_id = s.id AND description LIKE ? ESCAPE '\\')
      OR (length(?) >= 4 AND replace(replace(replace(replace(replace(c.phone, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '') LIKE ?) ORDER BY s.id DESC LIMIT ? OFFSET ?`,
      q, /^[\s#0-9]+$/.test(q) ? Number(digits) : 0, like, like, digits, `%${digits}%`, PAGE + 1, offset);
    return c.json({ sales: rows.slice(0, PAGE), hasMore: rows.length > PAGE } satisfies SaleList);
  });
  api.get('/sales/:day{\\d{4}-\\d{2}-\\d{2}}', (c) => c.json(salesOf(db, day.parse(c.req.param('day')))));
  api.get('/sales/:id{\\d+}', (c) => c.json(detail(idParam(c))));
  api.post('/sales', async (c) => {
    const v = await body(c, z.object({
      ...customerChoice, warrantyDays: z.int().min(0).max(3650).optional(),
      payments: z.array(z.object({ method: z.enum(METHODS), installments: cardInstallments, amountCents: cents.min(1, 'Informe um valor maior que zero.') })).max(METHODS.length),
      installments: z.array(z.object({ due: z.iso.date('Data inválida.'), amountCents: cents.min(1, 'Informe um valor maior que zero.') })).max(MAX_SALE_INSTALLMENTS, `Use até ${MAX_SALE_INSTALLMENTS} parcelas.`).default([]),
      useReserved: z.boolean().default(false), note: text(200).default(''), discountCents: cents.default(0),
      items: z.array(z.object({ description: required(200), quantity: z.int().min(1, 'Quantidade inválida.').max(9999), unitCents: cents, partId: z.int().nullable().default(null), deviceId: z.int().nullable().default(null) }))
        .min(1, 'Adicione pelo menos um item.').max(100),
      exchange: returnSchema.extend({ saleId: z.int() }).nullable().default(null),
    }));
    const user = c.var.user;
    if (v.exchange) requires(c, 'refund');
    if (v.installments.length) requires(c, 'credit');
    if (v.useReserved) requires(c, 'stock');
    const id = transaction(db, () => {
      const today = openDay();
      const gross = totalCents(v.items);
      if (v.discountCents) requires(c, 'discount');
      if (v.discountCents > gross) fail(400, 'O desconto não pode passar do total.');
      const total = gross - v.discountCents;
      if (!total) fail(400, 'O total da venda precisa ser maior que zero.');
      const back = v.exchange && takeBack(v.exchange.saleId, v.exchange, user.id, today);
      const credit = Math.min(back?.free ?? 0, total);
      const later = v.installments.reduce((n, p) => n + p.amountCents, 0);
      const paid = v.payments.reduce((n, p) => n + p.amountCents, 0) + later;
      if (paid !== total - credit) fail(400, `${later ? 'A entrada e as parcelas' : 'Os pagamentos'} somam ${money(paid)}, mas ${credit ? 'falta pagar' : 'a venda é de'} ${money(total - credit)}.`);
      const store = shop();
      const customerId = customers.resolve(v) ?? (v.exchange ? findSale(v.exchange.saleId).customerId : null);
      if (later && !customerId) fail(400, 'Identifique o cliente para vender a prazo.');
      if (v.installments.some((p, i) => p.due < (v.installments[i - 1]?.due ?? today))) fail(400, 'Confira os vencimentos: eles começam a partir de hoje e seguem a ordem das parcelas.');
      const warranty = v.warrantyDays ?? store.saleWarrantyDays;
      const saleId = Number(run('INSERT INTO sales (user_id, note, day, created_at, customer_id, warranty_until, credit_cents) VALUES (?, ?, ?, ?, ?, ?, ?)',
        user.id, v.note, today, now(), customerId, warranty ? addDays(today, warranty) : null, credit).lastInsertRowid);
      for (const p of v.payments) {
        const installments = p.method === 'credit' ? p.installments : 1;
        run('INSERT INTO sale_payments (sale_id, method, installments, amount_cents, fee_cents) VALUES (?, ?, ?, ?, ?)', saleId, p.method, installments, p.amountCents, cardFee(store, p.method, p.amountCents, installments));
      }
      for (const [i, p] of v.installments.entries()) run('INSERT INTO sale_installments (sale_id, number, due, amount_cents) VALUES (?, ?, ?, ?)', saleId, i + 1, p.due, p.amountCents);
      // Baixar o preço do item também é desconto, então os dois contam para o limite da pessoa.
      let listed = 0;
      const checkPrice = (name: string, price: number, unit: number) => { if (unit < price && !can(user, 'discount')) fail(403, `${name} custa ${money(price)}. Seu acesso não permite vender por menos.`); return Math.max(price, unit); };
      const discounts = spreadCents(v.discountCents, v.items.map((i) => i.quantity * i.unitCents));
      for (const [index, item] of v.items.entries()) {
        let cost = 0;
        let price = item.unitCents;
        if (item.deviceId !== null) {
          const device = get<{ price: number; cost: number; sale: number | null; canceled: string | null }>(`SELECT price_cents price, sale_id sale, canceled_at canceled,
            buy_cents + (SELECT COALESCE(SUM(amount_cents), 0) FROM used_costs WHERE device_id = d.id) cost FROM used_devices d WHERE id = ?`, item.deviceId) ?? fail(400, 'Aparelho usado não encontrado.');
          if (item.quantity !== 1 || item.partId !== null) fail(400, 'Cada aparelho usado é vendido em uma linha própria.');
          if (device.sale !== null || device.canceled) fail(409, `${item.description} não está mais à venda.`);
          price = checkPrice(item.description, device.price, item.unitCents);
          run('UPDATE used_devices SET sale_id = ? WHERE id = ?', saleId, item.deviceId);
          cost = device.cost;
        } else if (item.partId !== null) {
          if (!v.useReserved) checkFree(db, item.partId, item.quantity);
          const part = moveStock(db, item.partId, user.id, -item.quantity, `Venda ${saleId}`);
          price = checkPrice(part.name, part.price, item.unitCents);
          cost = part.cost;
        }
        listed += price * item.quantity;
        run('INSERT INTO sale_items (sale_id, part_id, device_id, description, quantity, unit_cents, cost_cents, discount_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', saleId, item.partId, item.deviceId, item.description, item.quantity, item.unitCents, cost, discounts[index]!);
      }
      const limit = discountLimit(user);
      if (can(user, 'discount') && (listed - total) * 10_000 > limit * listed) fail(403, `O desconto é de ${percentText(((listed - total) * 10_000) / listed)}, e o seu limite é de ${percentText(limit)}. Peça a um administrador.`);
      if (back) {
        payBack(back.id, back.free - credit, v.exchange!.method, saleId);
        audit(user.id, 'money', `Troca da venda ${v.exchange!.saleId} pela venda ${saleId}: ${money(back.value)} em produtos devolvidos`);
      }
      return saleId;
    });
    return c.json({ id }, 201);
  });
  api.post('/sales/:id/void', (c) => {
    requires(c, 'refund');
    const id = idParam(c);
    transaction(db, () => {
      const sale = findSale(id);
      if (sale.voided) fail(409, 'Esta venda já foi cancelada.');
      if (sale.items.some((i) => i.returned)) fail(409, 'Esta venda tem uma devolução. Cancele antes a devolução.');
      if (receiptsOf(db, 'i.sale_id = ?', id).some((r) => !r.voided)) fail(409, 'Esta venda tem parcelas recebidas. Estorne antes os recebimentos.');
      if (sale.day !== localDay() || isDayClosed(db, sale.day)) fail(409, 'Só dá para cancelar no mesmo dia, com o caixa aberto. Depois disso, abra a venda e registre uma devolução.');
      run('UPDATE sales SET voided_at = ? WHERE id = ?', now(), id);
      for (const item of sale.items) {
        if (item.partId !== null) moveStock(db, item.partId, c.var.user.id, item.quantity, `Venda ${id} cancelada`);
        if (item.deviceId !== null) run('UPDATE used_devices SET sale_id = NULL WHERE id = ?', item.deviceId);
      }
      audit(c.var.user.id, 'money', `Venda ${id} cancelada`);
      // Desfazer uma troca desfaz os dois lados.
      const back = get<{ id: number }>('SELECT id FROM sale_returns WHERE exchange_sale_id = ? AND voided_at IS NULL', id);
      if (back) undoReturn(back.id, c.var.user.id);
    });
    return c.json({ ok: true });
  });
  api.post('/sales/:id/returns', async (c) => {
    requires(c, 'refund');
    const v = await body(c, returnSchema);
    const id = idParam(c);
    transaction(db, () => {
      const back = takeBack(id, v, c.var.user.id, openDay());
      payBack(back.id, back.free, v.method, null);
      audit(c.var.user.id, 'money', `Devolução da venda ${id}: ${money(back.value)}`);
    });
    return c.json(detail(id), 201);
  });
  api.post('/sales/:id/returns/:return/void', (c) => {
    requires(c, 'refund');
    const id = idParam(c);
    transaction(db, () => {
      const back = readReturns(db, 'r.sale_id = ? AND r.id = ?', id, idParam(c, 'return'))[0] ?? fail(404, 'Devolução não encontrada.');
      if (back.voided) fail(409, 'Esta devolução já foi cancelada.');
      if (back.exchangeSaleId) fail(409, `Esta devolução faz parte de uma troca. Cancele a venda ${back.exchangeSaleId}.`);
      if (back.day !== localDay() || isDayClosed(db, back.day)) fail(409, 'Só dá para cancelar no mesmo dia, com o caixa aberto.');
      undoReturn(back.id, c.var.user.id);
    });
    return c.json(detail(id));
  });

  const serviceSchema = z.object({ name: required(200), priceCents: cents, partId: z.int().nullable().default(null), active: z.boolean().default(true) });
  const checkPart = (id: number | null) => { if (id !== null && !get('SELECT 1 FROM parts WHERE id = ?', id)) fail(400, 'Peça não encontrada no estoque.'); };
  api.get('/services', (c) => c.json(all<Service>(
    `SELECT s.id, s.name, s.price_cents priceCents, s.part_id partId, p.name partName, s.active
     FROM services s LEFT JOIN parts p ON p.id = s.part_id ORDER BY s.active DESC, s.name COLLATE NOCASE`).map((s) => ({ ...s, active: Boolean(s.active) }))));
  api.post('/services', async (c) => {
    requires(c, 'prices');
    const v = await body(c, serviceSchema);
    checkPart(v.partId);
    return c.json({ id: Number(run('INSERT INTO services (name, price_cents, part_id) VALUES (?, ?, ?)', v.name, v.priceCents, v.partId).lastInsertRowid) }, 201);
  });
  api.put('/services/:id', async (c) => {
    requires(c, 'prices');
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
    const v = await body(c, z.object({ kind: z.enum(MANUAL_EXPENSE_KINDS), description: required(200), method: z.enum(METHODS), amountCents: cents.min(1, 'Informe um valor maior que zero.') }));
    if (d > localDay()) fail(400, 'Este dia ainda não chegou.');
    transaction(db, () => {
      open(d);
      addExpense(db, c.var.user.id, { ...v, day: d });
    });
    return c.json(reply(d) as object, 201);
  });
  api.post('/admin/cash/:day/expenses/:id/void', (c) => {
    const d = day.parse(c.req.param('day'));
    transaction(db, () => {
      open(d);
      const e = get<{ voided: number; cents: number; description: string }>('SELECT voided_at IS NOT NULL voided, amount_cents cents, description FROM expenses WHERE id = ? AND day = ?', idParam(c), d) ?? fail(404, 'Despesa não encontrada.');
      if (e.voided) fail(409, `A despesa de ${money(e.cents)} já foi cancelada.`);
      if (get('SELECT 1 FROM used_devices WHERE expense_id = ?', idParam(c)) || get('SELECT 1 FROM used_costs WHERE expense_id = ?', idParam(c))) fail(409, 'Esta despesa é de um aparelho usado. Cancele a compra ou o gasto em Usados.');
      if (get('SELECT 1 FROM commission_payments WHERE expense_id = ?', idParam(c))) fail(409, 'Esta despesa é o pagamento de uma comissão. Cancele em Comissões.');
      if (get('SELECT 1 FROM outsourced WHERE expense_id = ?', idParam(c))) fail(409, 'Esta despesa é de outra oficina. Desfaça o pagamento em Fora da loja.');
      run('UPDATE expenses SET voided_at = ? WHERE id = ?', now(), idParam(c));
      // A conta que gerou esta despesa volta a ficar em aberto.
      run('UPDATE bills SET expense_id = NULL WHERE expense_id = ?', idParam(c));
      audit(c.var.user.id, 'money', `Despesa cancelada: ${e.description}, ${money(e.cents)}`);
    });
    return c.json(reply(d) as object);
  });
}

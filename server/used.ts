/** Aparelhos usados comprados para revenda. A venda é feita no balcão, em sales.ts. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type Customer, METHODS, type Method, money, type UsedCost, type UsedDetail, type UsedDevice, type User } from '../shared/domain.ts';
import { requires } from './access.ts';
import { type Audit, describeChanges } from './audit.ts';
import { customerChoice, type Customers } from './customers.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';
import { addExpense, isDayClosed } from './sales.ts';
import { checkFree } from './shopping.ts';
import { moveStock } from './stock.ts';

const DEVICE = `SELECT d.id, d.device_type deviceType, d.brand, d.model, d.serial, d.condition, d.accessories, d.day, d.buy_cents buyCents, d.price_cents priceCents,
  (SELECT COALESCE(SUM(amount_cents), 0) FROM used_costs WHERE device_id = d.id) costsCents, d.seller_id sellerId, c.name sellerName,
  d.sale_id saleId, s.day soldDay, (SELECT unit_cents - discount_cents FROM sale_items WHERE sale_id = d.sale_id AND device_id = d.id) soldCents, d.canceled_at IS NOT NULL canceled, d.expense_id expenseId, u.name author
  FROM used_devices d JOIN customers c ON c.id = d.seller_id JOIN users u ON u.id = d.user_id LEFT JOIN sales s ON s.id = d.sale_id`;
type Row = UsedDevice & { expenseId: number | null; author: string };
const serialKey = (serial: string) => serial.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function registerUsedRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, customers }: { audit: Audit; customers: Customers }) {
  const { all, get, run } = queries(db);
  const find = (id: number) => { const row = get<Row>(`${DEVICE} WHERE d.id = ?`, id) ?? fail(404, 'Aparelho não encontrado.'); return { ...row, canceled: Boolean(row.canceled) }; };
  /** Depois de vendido ou cancelado, a conta do aparelho não muda mais. */
  const available = (id: number) => { const d = find(id); if (d.canceled) fail(409, 'Esta compra foi cancelada.'); if (d.saleId) fail(409, 'Este aparelho já foi vendido.'); return d; };
  const costsOf = (id: number) => all<UsedCost>(`SELECT k.id, k.description, k.quantity, k.amount_cents amountCents, k.part_id partId, k.expense_id IS NOT NULL paid, k.created_at createdAt, u.name author
    FROM used_costs k JOIN users u ON u.id = k.user_id WHERE k.device_id = ? ORDER BY k.id`, id).map((k) => ({ ...k, paid: Boolean(k.paid) }));
  const detail = (id: number): UsedDetail => {
    const { expenseId, ...device } = find(id);
    return { ...device, costs: costsOf(id), seller: get<Customer>('SELECT id, name, phone, email, document, notes, created_at createdAt FROM customers WHERE id = ?', device.sellerId)!,
      method: expenseId ? get<{ method: Method }>('SELECT method FROM expenses WHERE id = ?', expenseId)!.method : null };
  };
  const pay = (userId: number, description: string, method: Method, amountCents: number) => {
    const day = localDay();
    if (isDayClosed(db, day)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
    return addExpense(db, userId, { kind: 'devices', description: description.slice(0, 200), method, amountCents, day });
  };
  const cancelExpense = (id: number) => {
    const { day } = get<{ day: string }>('SELECT day FROM expenses WHERE id = ?', id)!;
    if (day !== localDay() || isDayClosed(db, day)) fail(409, 'O dinheiro já saiu em outro dia, ou o caixa de hoje foi fechado. Não dá mais para cancelar.');
    run('UPDATE expenses SET voided_at = ? WHERE id = ?', now(), id);
  };

  const fields = { deviceType: required(60), brand: text(60), model: required(100), serial: required(100), condition: text(500), accessories: text(300), priceCents: cents };
  const document = text(30).refine((v) => [11, 14].includes(v.replace(/\D/g, '').length), 'Informe o CPF ou CNPJ completo.');
  const checkSerial = (serial: string, except = 0) => {
    if (serialKey(serial).length < 5) fail(400, 'Informe o IMEI ou número de série completo.');
    const same = all<{ id: number; serial: string }>('SELECT id, serial FROM used_devices WHERE sale_id IS NULL AND canceled_at IS NULL AND id <> ?', except).find((d) => serialKey(d.serial) === serialKey(serial));
    if (same) fail(409, `Este número de série já está no aparelho usado ${same.id}.`);
  };

  api.get('/used', (c) => c.json(all<Row>(`${DEVICE} WHERE d.canceled_at IS NULL ORDER BY d.sale_id IS NOT NULL, d.id DESC`).map(({ expenseId: _expense, author: _author, ...d }) => ({ ...d, canceled: false }))));
  api.get('/used/:id', (c) => c.json(detail(idParam(c))));
  api.post('/used', async (c) => {
    requires(c, 'used');
    const v = await body(c, z.object({ ...fields, ...customerChoice, document, buyCents: cents, method: z.enum(METHODS).nullable() }));
    const user = c.var.user;
    const id = transaction(db, () => {
      checkSerial(v.serial);
      const sellerId = customers.resolve(v) ?? fail(400, 'Escolha ou cadastre quem está vendendo.');
      run('UPDATE customers SET document = ? WHERE id = ?', v.document, sellerId);
      const name = `${v.brand} ${v.model}`.trim();
      // Sem forma de pagamento, a compra foi paga antes ou por fora e só entra na conta do aparelho.
      const expense = v.method && v.buyCents ? pay(user.id, `Compra de usado: ${name}, série ${v.serial}`, v.method, v.buyCents) : null;
      const created = Number(run(`INSERT INTO used_devices (user_id, seller_id, device_type, brand, model, serial, condition, accessories, buy_cents, price_cents, day, expense_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, user.id, sellerId, v.deviceType, v.brand, v.model, v.serial, v.condition, v.accessories, v.buyCents, v.priceCents, localDay(), expense, now()).lastInsertRowid);
      audit(user.id, 'money', `Usado ${created} comprado: ${name}, por ${money(v.buyCents)}`);
      return created;
    });
    return c.json({ id }, 201);
  });
  api.put('/used/:id', async (c) => {
    requires(c, 'used');
    const v = await body(c, z.object(fields));
    const id = idParam(c);
    transaction(db, () => {
      const before = available(id);
      checkSerial(v.serial, id);
      run('UPDATE used_devices SET device_type = ?, brand = ?, model = ?, serial = ?, condition = ?, accessories = ?, price_cents = ? WHERE id = ?',
        v.deviceType, v.brand, v.model, v.serial, v.condition, v.accessories, v.priceCents, id);
      const changed = describeChanges(before, { ...before, ...v }, { model: ['Modelo'], serial: ['Série'], priceCents: ['Preço', money] });
      if (changed) audit(c.var.user.id, 'stock', `Usado ${id}: ${changed}`);
    });
    return c.json(detail(id));
  });
  api.post('/used/:id/cancel', (c) => {
    requires(c, 'used');
    const id = idParam(c);
    transaction(db, () => {
      const device = available(id);
      if (costsOf(id).length) fail(409, 'Retire antes os gastos lançados neste aparelho.');
      if (get('SELECT 1 FROM sale_items WHERE device_id = ?', id)) fail(409, 'Este aparelho já passou por uma venda, então a compra não pode ser cancelada.');
      if (device.expenseId) cancelExpense(device.expenseId);
      run('UPDATE used_devices SET canceled_at = ? WHERE id = ?', now(), id);
      audit(c.var.user.id, 'money', `Compra do usado ${id} cancelada: ${money(device.buyCents)}`);
    });
    return c.json({ ok: true });
  });

  /** Peça do estoque sai pelo custo. Outro gasto pode sair do caixa de hoje ou só entrar na conta do aparelho. */
  api.post('/used/:id/costs', async (c) => {
    requires(c, 'used');
    const v = await body(c, z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('part'), partId: z.int(), quantity: z.int().min(1, 'Quantidade inválida.').max(999), useReserved: z.boolean().default(false) }),
      z.object({ kind: z.literal('other'), description: required(200), amountCents: cents.min(1, 'Informe um valor maior que zero.'), method: z.enum(METHODS).nullable() }),
    ]));
    const id = idParam(c);
    const userId = c.var.user.id;
    transaction(db, () => {
      available(id);
      const add = (partId: number | null, description: string, quantity: number, amount: number, expense: number | null) =>
        run('INSERT INTO used_costs (device_id, user_id, part_id, description, quantity, amount_cents, expense_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, userId, partId, description, quantity, amount, expense, now());
      if (v.kind === 'part') {
        if (v.useReserved) requires(c, 'stock'); else checkFree(db, v.partId, v.quantity);
        const part = moveStock(db, v.partId, userId, -v.quantity, `Usada no aparelho usado ${id}`);
        add(v.partId, part.name, v.quantity, part.cost * v.quantity, null);
      } else add(null, v.description, 1, v.amountCents, v.method ? pay(userId, `Usado ${id}: ${v.description}`, v.method, v.amountCents) : null);
    });
    return c.json(detail(id), 201);
  });
  api.post('/used/:id/costs/:cost/remove', (c) => {
    requires(c, 'used');
    const id = idParam(c);
    transaction(db, () => {
      available(id);
      const cost = get<{ partId: number | null; quantity: number; expense: number | null }>('SELECT part_id partId, quantity, expense_id expense FROM used_costs WHERE id = ? AND device_id = ?', idParam(c, 'cost'), id) ?? fail(404, 'Gasto não encontrado.');
      if (cost.partId) moveStock(db, cost.partId, c.var.user.id, cost.quantity, `Devolvida do aparelho usado ${id}`);
      run('DELETE FROM used_costs WHERE id = ?', idParam(c, 'cost'));
      if (cost.expense) cancelExpense(cost.expense);
    });
    return c.json(detail(id));
  });
}

/** O que está fora da loja e precisa voltar: aparelho em outra oficina, aparelho reserva com o cliente e peça com defeito no fornecedor. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type Claim, CLAIM_OUTCOME_LABEL, CLAIM_OUTCOMES, type Loan, type Loaner, loanLate, METHODS, money, type OrderDetail, type Outside, type Outsourced, type Status, type User } from '../shared/domain.ts';
import { requires } from './access.ts';
import type { Audit } from './audit.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries, required, text } from './http.ts';
import { readPng, signatureSchema } from './intake.ts';
import { addExpense, isDayClosed } from './sales.ts';
import { checkFree } from './shopping.ts';
import { moveStock } from './stock.ts';

type Args = (string | number)[];
const number = (id: number) => String(id).padStart(4, '0');
const day = z.iso.date('Data inválida.');
const device = "trim(o.device_type || ' ' || o.brand || ' ' || o.model)";

export const claimsOf = (db: DatabaseSync, where: string, ...args: Args) => queries(db).all<Claim>(
  `SELECT k.id, k.part_id partId, p.name partName, k.supplier, COALESCE(s.phone, '') supplierPhone, k.quantity, k.cost_cents costCents, k.from_stock fromStock, k.order_id orderId, r.sale_id saleId, k.reason, k.day,
    k.sent_day sentDay, k.outcome, k.recovered_cents recoveredCents, k.resolved_day resolvedDay, u.name author
   FROM claims k JOIN parts p ON p.id = k.part_id JOIN users u ON u.id = k.user_id LEFT JOIN suppliers s ON s.name = k.supplier LEFT JOIN sale_returns r ON r.id = k.return_id
   WHERE k.canceled_at IS NULL AND ${where}`, ...args).map((c) => ({ ...c, fromStock: Boolean(c.fromStock) }));
export const outsourcedOf = (db: DatabaseSync, where: string, ...args: Args) => queries(db).all<Outsourced>(
  `SELECT x.id, x.order_id orderId, ${device} device, c.name customerName, x.provider, COALESCE(s.phone, '') providerPhone, x.description, x.cost_cents costCents, x.sent_day sentDay, x.due,
    x.returned_day returnedDay, x.paid_day paidDay, e.method, u.name author
   FROM outsourced x JOIN orders o ON o.id = x.order_id JOIN customers c ON c.id = o.customer_id JOIN users u ON u.id = x.user_id LEFT JOIN suppliers s ON s.name = x.provider LEFT JOIN expenses e ON e.id = x.expense_id
   WHERE x.canceled_at IS NULL AND ${where}`, ...args);
export const loansOf = (db: DatabaseSync, where: string, ...args: Args) => queries(db).all<Loan>(
  `SELECT l.id, l.loaner_id loanerId, d.name loanerName, d.serial, l.order_id orderId, o.status orderStatus, c.id customerId, c.name customerName, c.phone customerPhone, l.day, l.due, l.condition, l.accessories,
    l.returned_day returnedDay, l.returned_note returnedNote, l.signed_name signedName, l.signed_at signedAt, u.name author
   FROM loans l JOIN loaners d ON d.id = l.loaner_id JOIN orders o ON o.id = l.order_id JOIN customers c ON c.id = o.customer_id JOIN users u ON u.id = l.user_id WHERE ${where}`, ...args);
export function outsideCount(db: DatabaseSync) {
  const today = localDay();
  const away = outsourcedOf(db, 'x.returned_day IS NULL');
  const loans = loansOf(db, 'l.returned_day IS NULL');
  return { count: away.length + loans.length, late: away.filter((x) => x.due !== null && x.due < today).length + loans.filter((l) => loanLate(l, today)).length };
}

/** Produto devolvido com defeito em uma venda. O custo já foi contado nela, então nada sai do estoque. */
export function claimReturned(db: DatabaseSync, userId: number, returnId: number, partId: number, quantity: number, reason: string) {
  queries(db).run(`INSERT INTO claims (user_id, part_id, supplier, quantity, cost_cents, from_stock, return_id, reason, day, created_at) SELECT ?, id, supplier, ?, cost_cents, 0, ?, ?, ?, ? FROM parts WHERE id = ?`,
    userId, quantity, returnId, reason || 'Devolvido pelo cliente', localDay(), now(), partId);
}
export function cancelReturnedClaims(db: DatabaseSync, returnId: number) {
  const { get, run } = queries(db);
  if (get('SELECT 1 FROM claims WHERE return_id = ? AND canceled_at IS NULL AND outcome IS NOT NULL', returnId)) fail(409, 'O defeito deste produto já foi acertado com o fornecedor. Reabra em Fora da loja antes de cancelar a devolução.');
  run('UPDATE claims SET canceled_at = ? WHERE return_id = ? AND canceled_at IS NULL', now(), returnId);
}

interface Deps { orderRow: (id: number) => { id: number; status: Status; warrantyOf: number | null }; orderDetail: (id: number) => OrderDetail; addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void; audit: Audit }
export function registerOutsideRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { orderRow, orderDetail, addEvent, audit }: Deps) {
  const { all, get, run } = queries(db);
  const openOrder = (id: number) => { const o = orderRow(id); if (o.status === 'delivered' || o.status === 'canceled') fail(409, 'Esta ordem já foi encerrada.'); return o; };
  const outside = (): Outside => {
    const loans = loansOf(db, 'l.returned_day IS NULL');
    return {
      claims: claimsOf(db, 'k.outcome IS NULL ORDER BY k.supplier COLLATE NOCASE, k.day, k.id'),
      outsourced: outsourcedOf(db, 'x.returned_day IS NULL OR x.paid_day IS NULL ORDER BY x.returned_day IS NOT NULL, COALESCE(x.due, x.sent_day), x.id'),
      loaners: all<Omit<Loaner, 'loan'>>('SELECT id, name, serial, notes, active FROM loaners ORDER BY active DESC, name COLLATE NOCASE').map((d) => ({ ...d, active: Boolean(d.active), loan: loans.find((l) => l.loanerId === d.id) ?? null })),
      history: { claims: claimsOf(db, 'k.outcome IS NOT NULL ORDER BY k.resolved_day DESC, k.id DESC LIMIT 30'), outsourced: outsourcedOf(db, 'x.paid_day IS NOT NULL ORDER BY x.returned_day DESC, x.id DESC LIMIT 30') },
    };
  };
  api.get('/outside', (c) => c.json(outside()));

  // ---------- Peça com defeito ----------
  const findClaim = (id: number) => claimsOf(db, 'k.id = ?', id)[0] ?? fail(404, 'Registro não encontrado.');
  const pendingClaim = (id: number) => { const k = findClaim(id); return k.outcome ? fail(409, 'Este defeito já foi acertado com o fornecedor.') : k; };
  api.post('/claims', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({ partId: z.int(), quantity: z.int().min(1, 'Quantidade inválida.').max(9999), reason: required(200), orderId: z.int().nullable().default(null), fromStock: z.boolean() }));
    const user = c.var.user;
    transaction(db, () => {
      const part = get<{ name: string; supplier: string; cost: number }>('SELECT name, supplier, cost_cents cost FROM parts WHERE id = ?', v.partId) ?? fail(404, 'Peça não encontrada no estoque.');
      const order = v.orderId === null ? null : orderRow(v.orderId);
      if (v.fromStock) {
        if (!order) checkFree(db, v.partId, v.quantity);
        moveStock(db, v.partId, user.id, -v.quantity, `Com defeito${order ? `, ordem ${number(order.id)}` : ''}: ${v.reason}`);
      } else {
        // A peça já tinha saído do estoque por esta ordem ou pela que deu a garantia.
        const used = order && get<{ n: number }>("SELECT COALESCE(SUM(quantity), 0) n FROM order_lines WHERE part_id = ? AND order_id IN (?, ?)", v.partId, order.id, order.warrantyOf ?? 0)!.n;
        if (!used) fail(400, 'Esta peça não foi usada na ordem. Marque que ela sai do estoque.');
        const claimed = get<{ n: number }>('SELECT COALESCE(SUM(quantity), 0) n FROM claims WHERE part_id = ? AND from_stock = 0 AND canceled_at IS NULL AND order_id IN (?, ?)', v.partId, order!.id, order!.warrantyOf ?? 0)!.n;
        if (claimed + v.quantity > used!) fail(409, `A ordem usou ${used} de ${part.name}, e ${claimed} já ${claimed === 1 ? 'está registrada' : 'estão registradas'} com defeito.`);
      }
      run('INSERT INTO claims (user_id, part_id, supplier, quantity, cost_cents, from_stock, order_id, reason, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        user.id, v.partId, part.supplier, v.quantity, part.cost, v.fromStock ? 1 : 0, v.orderId, v.reason, localDay(), now());
      if (order) addEvent(order.id, user.id, `Peça com defeito: ${v.quantity} × ${part.name}. ${v.reason}`, false);
    });
    return c.json(v.orderId === null ? outside() : orderDetail(v.orderId), 201);
  });
  api.post('/claims/:id/sent', async (c) => {
    requires(c, 'stock');
    const { sent, supplier } = await body(c, z.object({ sent: z.boolean(), supplier: text(200).optional() }));
    const k = pendingClaim(idParam(c));
    run('UPDATE claims SET sent_day = ?, supplier = COALESCE(?, supplier) WHERE id = ?', sent ? localDay() : null, supplier ?? null, k.id);
    return c.json(outside());
  });
  api.post('/claims/:id/resolve', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({ outcome: z.enum(CLAIM_OUTCOMES), creditCents: cents.default(0) }));
    transaction(db, () => {
      const k = pendingClaim(idParam(c));
      if (v.outcome === 'credited' && !v.creditCents) fail(400, 'Informe o valor do crédito.');
      if (v.outcome === 'replaced') moveStock(db, k.partId, c.var.user.id, k.quantity, 'Trocada pelo fornecedor');
      const recovered = v.outcome === 'replaced' ? k.quantity * k.costCents : v.outcome === 'credited' ? v.creditCents : 0;
      run('UPDATE claims SET outcome = ?, recovered_cents = ?, resolved_day = ? WHERE id = ?', v.outcome, recovered, localDay(), k.id);
      audit(c.var.user.id, 'stock', `Defeito de ${k.quantity} × ${k.partName}: ${CLAIM_OUTCOME_LABEL[v.outcome].toLowerCase()}${v.outcome === 'credited' ? ` de ${money(recovered)}` : ''}`);
    });
    return c.json(outside());
  });
  /** Desfaz um passo: primeiro o acerto, depois o registro. */
  api.post('/claims/:id/undo', (c) => {
    requires(c, 'stock');
    transaction(db, () => {
      const k = findClaim(idParam(c));
      const userId = c.var.user.id;
      if (k.outcome) {
        if (k.outcome === 'replaced') moveStock(db, k.partId, userId, -k.quantity, 'Troca do fornecedor desfeita');
        run('UPDATE claims SET outcome = NULL, recovered_cents = 0, resolved_day = NULL WHERE id = ?', k.id);
        audit(userId, 'stock', `Acerto do defeito de ${k.quantity} × ${k.partName} desfeito`);
      } else {
        if (k.fromStock) moveStock(db, k.partId, userId, k.quantity, 'Registro de defeito cancelado');
        run('UPDATE claims SET canceled_at = ? WHERE id = ?', now(), k.id);
        audit(userId, 'stock', `Registro de defeito cancelado: ${k.quantity} × ${k.partName}`);
      }
    });
    return c.json(outside());
  });

  // ---------- Outra oficina ----------
  const fields = { provider: required(120), phone: text(30).refine((p) => { const n = p.replace(/\D/g, '').length; return !n || (n >= 10 && n <= 13); }, 'Informe o telefone com DDD.').default(''), description: required(300), costCents: cents, due: day.nullable().default(null) };
  const savePhone = (name: string, phone: string) => { if (phone) run('INSERT INTO suppliers (name, phone) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET phone = excluded.phone', name, phone); };
  const findJob = (id: number) => outsourcedOf(db, 'x.id = ?', id)[0] ?? fail(404, 'Envio não encontrado.');
  api.post('/orders/:id/outsourced', async (c) => {
    const v = await body(c, z.object(fields));
    const id = idParam(c);
    transaction(db, () => {
      openOrder(id);
      if (outsourcedOf(db, 'x.order_id = ? AND x.returned_day IS NULL', id).length) fail(409, 'Este aparelho já está em outra oficina.');
      savePhone(v.provider, v.phone);
      run('INSERT INTO outsourced (order_id, user_id, provider, description, cost_cents, sent_day, due, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, c.var.user.id, v.provider, v.description, v.costCents, localDay(), v.due, now());
      addEvent(id, c.var.user.id, `Enviado para ${v.provider}: ${v.description}`, false);
    });
    return c.json(orderDetail(id), 201);
  });
  api.put('/outsourced/:id', async (c) => {
    const v = await body(c, z.object(fields));
    const job = findJob(idParam(c));
    if (job.returnedDay) fail(409, 'Este aparelho já voltou.');
    transaction(db, () => {
      savePhone(v.provider, v.phone);
      run('UPDATE outsourced SET provider = ?, description = ?, cost_cents = ?, due = ? WHERE id = ?', v.provider, v.description, v.costCents, v.due, job.id);
    });
    return c.json(orderDetail(job.orderId));
  });
  api.post('/outsourced/:id/return', async (c) => {
    const v = await body(c, z.object({ costCents: cents }));
    const job = findJob(idParam(c));
    transaction(db, () => {
      if (job.returnedDay) fail(409, 'A volta deste aparelho já foi registrada.');
      run('UPDATE outsourced SET cost_cents = ?, returned_day = ?, paid_day = ? WHERE id = ?', v.costCents, localDay(), v.costCents ? null : localDay(), job.id);
      addEvent(job.orderId, c.var.user.id, `Voltou de ${job.provider}, custo de ${money(v.costCents)}`, false);
    });
    return c.json(orderDetail(job.orderId));
  });
  /** Sem forma, foi pago por fora e não passa pelo caixa de hoje. */
  api.post('/outsourced/:id/pay', async (c) => {
    requires(c, 'cash');
    const { method } = await body(c, z.object({ method: z.enum(METHODS).nullable() }));
    const job = findJob(idParam(c));
    transaction(db, () => {
      if (!job.returnedDay) fail(409, 'Registre antes a volta do aparelho, com o valor final.');
      if (job.paidDay) fail(409, 'Este serviço já foi pago.');
      const today = localDay();
      if (method && isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      const expense = method ? addExpense(db, c.var.user.id, { kind: 'outsourcing', description: `${job.provider}, ordem ${number(job.orderId)}: ${job.description}`.slice(0, 200), method, amountCents: job.costCents, day: today }) : null;
      run('UPDATE outsourced SET paid_day = ?, expense_id = ? WHERE id = ?', today, expense, job.id);
      audit(c.var.user.id, 'money', `${job.provider} ${method ? 'recebeu' : 'marcado como já pago:'} ${money(job.costCents)} pela ordem ${number(job.orderId)}`);
    });
    return c.json(orderDetail(job.orderId));
  });
  /** Desfaz um passo: o pagamento, a volta ou o envio. */
  api.post('/outsourced/:id/undo', (c) => {
    const job = findJob(idParam(c));
    const userId = c.var.user.id;
    if (job.paidDay && job.costCents) requires(c, 'cash');
    transaction(db, () => {
      if (job.paidDay && job.costCents) {
        const expense = get<{ id: number; day: string }>('SELECT e.id, e.day FROM outsourced x JOIN expenses e ON e.id = x.expense_id WHERE x.id = ?', job.id);
        if (expense && isDayClosed(db, expense.day)) fail(409, 'O caixa do dia deste pagamento está fechado. Reabra-o para desfazer.');
        if (expense) run('UPDATE expenses SET voided_at = ? WHERE id = ?', now(), expense.id);
        run('UPDATE outsourced SET paid_day = NULL, expense_id = NULL WHERE id = ?', job.id);
        audit(userId, 'money', `Pagamento a ${job.provider} desfeito: ${money(job.costCents)}, ordem ${number(job.orderId)}`);
      } else if (job.returnedDay) {
        openOrder(job.orderId);
        if (outsourcedOf(db, 'x.order_id = ? AND x.returned_day IS NULL', job.orderId).length) fail(409, 'Este aparelho já saiu de novo para outra oficina.');
        run('UPDATE outsourced SET returned_day = NULL, paid_day = NULL WHERE id = ?', job.id);
        addEvent(job.orderId, userId, `Volta de ${job.provider} desfeita`, false);
      } else {
        run('UPDATE outsourced SET canceled_at = ? WHERE id = ?', now(), job.id);
        addEvent(job.orderId, userId, `Envio para ${job.provider} cancelado`, false);
      }
    });
    return c.json(orderDetail(job.orderId));
  });

  // ---------- Aparelho reserva ----------
  const loaner = z.object({ name: required(120), serial: text(100).default(''), notes: text(300).default(''), active: z.boolean().default(true) });
  api.post('/loaners', async (c) => {
    requires(c, 'stock');
    const v = await body(c, loaner);
    run('INSERT INTO loaners (name, serial, notes) VALUES (?, ?, ?)', v.name, v.serial, v.notes);
    return c.json(outside(), 201);
  });
  api.put('/loaners/:id', async (c) => {
    requires(c, 'stock');
    const v = await body(c, loaner);
    if (!v.active && get('SELECT 1 FROM loans WHERE loaner_id = ? AND returned_day IS NULL', idParam(c))) fail(409, 'Este aparelho está com um cliente.');
    if (!run('UPDATE loaners SET name = ?, serial = ?, notes = ?, active = ? WHERE id = ?', v.name, v.serial, v.notes, v.active ? 1 : 0, idParam(c)).changes) fail(404, 'Aparelho não encontrado.');
    return c.json(outside());
  });
  const findLoan = (id: number) => loansOf(db, 'l.id = ?', id)[0] ?? fail(404, 'Empréstimo não encontrado.');
  const activeLoan = (id: number) => { const l = findLoan(id); return l.returnedDay ? fail(409, 'Este aparelho já foi devolvido.') : l; };
  api.get('/loans/:id', (c) => c.json(findLoan(idParam(c))));
  api.post('/orders/:id/loans', async (c) => {
    const v = await body(c, z.object({ loanerId: z.int(), due: day.nullable().default(null), condition: text(300).default(''), accessories: text(300).default('') }));
    const id = idParam(c);
    transaction(db, () => {
      openOrder(id);
      const found = get<{ name: string; active: number }>('SELECT name, active FROM loaners WHERE id = ?', v.loanerId);
      if (!found?.active) return fail(404, 'Aparelho reserva não encontrado.');
      if (get('SELECT 1 FROM loans WHERE loaner_id = ? AND returned_day IS NULL', v.loanerId)) fail(409, `${found.name} já está com outro cliente.`);
      run('INSERT INTO loans (loaner_id, order_id, user_id, day, due, condition, accessories, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', v.loanerId, id, c.var.user.id, localDay(), v.due, v.condition, v.accessories, now());
      addEvent(id, c.var.user.id, `Aparelho reserva emprestado: ${found.name}`, true);
    });
    return c.json(orderDetail(id), 201);
  });
  api.put('/loans/:id', async (c) => {
    const { due } = await body(c, z.object({ due: day.nullable() }));
    const l = activeLoan(idParam(c));
    run('UPDATE loans SET due = ? WHERE id = ?', due, l.id);
    return c.json(orderDetail(l.orderId));
  });
  api.post('/loans/:id/return', async (c) => {
    const { note } = await body(c, z.object({ note: text(300).default('') }));
    const l = activeLoan(idParam(c));
    transaction(db, () => {
      run('UPDATE loans SET returned_day = ?, returned_note = ? WHERE id = ?', localDay(), note, l.id);
      addEvent(l.orderId, c.var.user.id, `Aparelho reserva devolvido: ${l.loanerName}`, true);
      // O estado na volta fica entre a equipe.
      if (note) addEvent(l.orderId, c.var.user.id, `${l.loanerName} voltou assim: ${note}`, false);
    });
    return c.json(orderDetail(l.orderId));
  });
  api.post('/loans/:id/signature', async (c) => {
    const v = await body(c, signatureSchema);
    const l = activeLoan(idParam(c));
    db.prepare('UPDATE loans SET signed_name = ?, signed_at = ?, png = ? WHERE id = ?').run(v.name, now(), readPng(v.image), l.id);
    addEvent(l.orderId, c.var.user.id, `Termo do aparelho reserva assinado por ${v.name}`, true);
    return c.json(findLoan(l.id), 201);
  });
  api.get('/loans/:id/signature', (c) => {
    const row = get<{ png: Uint8Array<ArrayBuffer> | null }>('SELECT png FROM loans WHERE id = ?', idParam(c));
    return row?.png ? c.body(row.png, 200, { 'Content-Type': 'image/png' }) : fail(404, 'Assinatura não encontrada.');
  });
}

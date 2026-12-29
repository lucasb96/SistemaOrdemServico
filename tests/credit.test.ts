import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import { cardFee, type CashDay, cashTotals, type CommissionDetail, type CommissionList, type GoalReport, type OpenInstallment, type OrderDetail, type Part, type PublicOrder, type QueueItem, type Report, type SaleDetail, type SearchHit, splitCents } from '../shared/domain.ts';
import { admin, client, order, setup } from './helpers.ts';

const today = localDay();
const shopBody = { name: 'Loja', phone: '', address: '', warrantyDays: 90, terms: '', publicUrl: '', diagnosticFeeCents: 0, pixKeyType: 'cnpj', pixKey: '', pixCity: '' };
type Staff = Awaited<ReturnType<typeof setup>>['staff'];
const newUser = async (app: Parameters<typeof client>[0], staff: Staff, name: string, role: string, more = {}) => {
  await staff('POST', '/admin/users', { name, email: `${name}@loja.com`, password: 'senha-forte', role, ...more });
  const user = client(app);
  assert.equal((await user('POST', '/login', { email: `${name}@loja.com`, password: 'senha-forte' })).status, 200);
  return user;
};

test('orçamento com opções: cliente escolhe a tela, deixa um item de fora e só o escolhido conta', async () => {
  const { staff, guest, id, detail } = await setup();
  await staff('POST', '/parts', { name: 'Tela original', quantity: 2, minQuantity: 0, costCents: 30000, priceCents: 60000 });
  await staff('POST', '/parts', { name: 'Tela compatível', quantity: 2, minQuantity: 0, costCents: 15000, priceCents: 35000 });
  const option = (description: string, unitCents: number, partId: number) => ({ kind: 'part', description, quantity: 1, unitCents, partId, choice: 'Tela' });
  const service = { kind: 'service', description: 'Mão de obra', quantity: 1, unitCents: 10000 };
  assert.equal((await staff('PUT', `/orders/${id}/items`, { items: [option('Tela original', 60000, 1)] })).status, 400, 'um grupo precisa de duas opções');
  await staff('PUT', `/orders/${id}/items`, { items: [option('Tela original', 60000, 1), option('Tela compatível', 35000, 2), service, { ...service, description: 'Limpeza', unitCents: 5000, optional: true }] });
  assert.deepEqual((await detail()).items.map((i) => i.chosen), [true, false, true, true], 'antes da resposta vale a primeira opção');
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  const { token } = await detail();
  const page = (await guest<PublicOrder>('GET', `/public/${token}`)).data;
  assert.equal(page.dueCents, 75000);
  const [original, compatible, labor, cleaning] = page.items.map((i) => i.id) as [number, number, number, number];
  const decide = (chosen?: number[]) => guest('POST', `/public/${token}/decision`, { decision: 'approved', name: 'Bia', version: page.quoteVersion, chosen });
  assert.equal((await decide([original, compatible, labor])).status, 400, 'duas telas não');
  assert.equal((await decide([labor])).status, 400, 'nenhuma tela também não');
  // O item fixo vale mesmo que a página não o mande.
  assert.equal((await decide([compatible])).status, 200);
  const approved = await detail();
  assert.deepEqual(approved.items.map((i) => i.chosen), [false, true, true, false]);
  assert.match(approved.events.map((e) => e.message).join('\n'), /Escolhido: Tela compatível, Mão de obra\. Total: R\$\s450,00/);
  assert.equal(cleaning > 0, true);
  await staff('POST', `/orders/${id}/status`, { status: 'repairing' });
  assert.deepEqual((await staff<Part[]>('GET', '/parts')).data.map((p) => [p.name, p.quantity]), [['Tela compatível', 1], ['Tela original', 2]]);
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  const report = (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
  assert.deepEqual([report.billedCents, report.partsCostCents], [45000, 15000]);
  assert.equal((await staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'cash', amountCents: 45001 })).status, 409);
});

test('verificação na saída fica ao lado da entrada e fecha com a ordem', async () => {
  const { staff, guest, id, detail } = await setup();
  const list = { screen: 'fail', camera: 'ok', sound: 'ok', buttons: 'ok', charging: 'untested' };
  await staff('PUT', `/orders/${id}/checklist`, list);
  assert.equal((await staff('PUT', `/orders/${id}/checklist/out`, { ...list, screen: 'ok' })).status, 200);
  const page = (await guest<PublicOrder>('GET', `/public/${(await detail()).token}`)).data;
  assert.deepEqual([page.checklist!.screen, page.checklistOut!.screen], ['fail', 'ok']);
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal((await staff('PUT', `/orders/${id}/checklist/out`, list)).status, 409);
});

test('taxa do crédito segue o número de parcelas, e a falta usa a anterior', async () => {
  const fees = [500, null, 700, ...Array<null>(8).fill(null)];
  const store = { debitFeeBps: 100, creditFeeBps: 300, installmentFees: fees };
  assert.deepEqual([1, 2, 3, 4, 12].map((n) => cardFee(store, 'credit', 10000, n)), [300, 500, 500, 700, 700]);
  assert.equal(cardFee(store, 'debit', 10000, 4), 100);
  assert.deepEqual(splitCents(10000, 3), [3334, 3333, 3333]);
  const { staff } = await setup();
  assert.equal((await staff('PUT', '/admin/shop', { ...shopBody, debitFeeBps: 100, creditFeeBps: 300, installmentFees: fees })).status, 200);
  const item = { description: 'Fone', quantity: 1, unitCents: 10000 };
  await staff('POST', '/sales', { payments: [{ method: 'credit', installments: 4, amountCents: 10000 }], items: [item] });
  await staff('POST', '/sales', { payments: [{ method: 'cash', installments: 4, amountCents: 10000 }], items: [item] });
  const fee = async () => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data.cardFeesCents;
  assert.equal(await fee(), 700);
  const sale = (await staff<SaleDetail>('GET', '/sales/1')).data;
  assert.deepEqual([sale.payments[0]!.installments, (await staff<SaleDetail>('GET', '/sales/2')).data.payments[0]!.installments], [4, 1]);
  await staff('POST', '/sales/1/returns', { items: [{ itemId: sale.items[0]!.id, quantity: 1, restock: false }], method: 'credit' });
  assert.equal(await fee(), 0, 'a devolução desfaz a mesma taxa');
});

test('venda a prazo: exige cliente, recebe parcela no caixa e a devolução abate o que falta', async () => {
  const { app, staff } = await setup();
  const items = [{ description: 'Caixa de som', quantity: 2, unitCents: 15000 }];
  const installments = [{ due: today, amountCents: 10000 }, { due: addDays(today, 30), amountCents: 10000 }];
  const body = { payments: [{ method: 'cash', amountCents: 10000 }], installments, items };
  assert.equal((await staff('POST', '/sales', body)).status, 400, 'sem cliente');
  assert.equal((await staff('POST', '/sales', { ...body, customerId: 1, installments: [...installments].reverse() })).status, 400, 'fora de ordem');
  assert.equal((await staff('POST', '/sales', { ...body, customerId: 1, installments: installments.slice(1) })).status, 400, 'não fecha o total');
  const attendant = await newUser(app, staff, 'nina', 'attendant');
  assert.equal((await attendant('POST', '/sales', { ...body, customerId: 1 })).status, 403);
  assert.equal((await staff('POST', '/sales', { ...body, customerId: 1 })).status, 201);
  let sale = (await staff<SaleDetail>('GET', '/sales/1')).data;
  assert.deepEqual([sale.owedCents, sale.installments.length], [20000, 2]);
  assert.deepEqual((await staff<OpenInstallment[]>('GET', '/installments')).data.map((i) => [i.number, i.count, i.openCents, i.customerName]), [[1, 2, 10000, 'Bia Souza'], [2, 2, 10000, 'Bia Souza']]);
  const pay = (item: number, amountCents: number, method = 'pix') => attendant<SaleDetail>('POST', `/sales/1/installments/${item}/payments`, { method, amountCents });
  assert.equal((await pay(1, 10001)).status, 409);
  await pay(1, 4000);
  sale = (await pay(1, 6000, 'cash')).data;
  assert.deepEqual([sale.owedCents, sale.receipts.length], [10000, 2]);
  assert.equal((await pay(1, 1)).status, 409, 'já paga');
  const cash = async () => (await staff<CashDay>('GET', `/admin/cash/${today}`)).data;
  assert.deepEqual([cashTotals(await cash()).received, cashTotals(await cash(), 'cash').received], [20000, 16000]);
  const report = (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
  assert.deepEqual([report.salesCents, report.received.reduce((n, r) => n + r.cents, 0)], [30000, 20000], 'o lucro é da venda, o dinheiro é do dia');
  assert.equal((await staff('POST', '/sales/1/void')).status, 409, 'tem parcela recebida');
  // Uma caixa volta: 150,00. Abate a parcela de 100,00 e devolve 50,00.
  const back = (await staff<SaleDetail>('POST', '/sales/1/returns', { items: [{ itemId: sale.items[0]!.id, quantity: 1, restock: false }], method: 'cash' })).data;
  assert.deepEqual([back.owedCents, back.returns[0]!.abatedCents, back.returns[0]!.amountCents, back.installments[1]!.abatedCents], [0, 10000, 5000, 10000]);
  assert.equal(cashTotals(await cash()).received, 15000);
  const undone = (await staff<SaleDetail>('POST', '/sales/1/returns/1/void')).data;
  assert.equal(undone.owedCents, 10000);
  assert.equal((await staff<SaleDetail>('PUT', '/sales/1/installments/2', { due: addDays(today, 40) })).data.installments[1]!.due, addDays(today, 40));
  assert.equal((await staff('POST', `/sales/1/receipts/2/void`)).status, 200);
  assert.equal((await staff<SaleDetail>('GET', '/sales/1')).data.owedCents, 16000);
  assert.equal((await attendant('POST', `/sales/1/receipts/1/void`)).status, 403);
});

test('peça de ordem aprovada fica reservada: o balcão não vende sem confirmar', async () => {
  const { app, staff, id, detail } = await setup();
  await staff('POST', '/parts', { name: 'Tela', quantity: 2, minQuantity: 0, costCents: 100, priceCents: 1000 });
  const line = { kind: 'part', description: 'Tela', quantity: 1, unitCents: 1000, partId: 1 };
  await staff('PUT', `/orders/${id}/items`, { items: [{ ...line, quantity: 3 }] });
  const stock = async () => { const [p] = (await staff<Part[]>('GET', '/parts')).data; return [p!.quantity, p!.reserved]; };
  assert.deepEqual(await stock(), [2, 0]);
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  await staff('POST', `/orders/${id}/quote`, { action: 'approve' });
  assert.deepEqual(await stock(), [2, 2]);
  assert.deepEqual((await detail()).reservations, [{ partId: 1, name: 'Tela', needed: 3, covered: 2 }]);
  assert.match((await detail()).events.map((e) => e.message).join('\n'), /Falta comprar: 1 × Tela[\s\S]*separadas no estoque: 2 × Tela/);
  const sale = { payments: [{ method: 'cash', amountCents: 1000 }], items: [{ description: 'Tela', quantity: 1, unitCents: 1000, partId: 1 }] };
  const refused = await staff('POST', '/sales', sale);
  assert.equal(refused.status, 409);
  assert.match(String(refused.data.error), /reservadas para a ordem 0001/);
  const attendant = await newUser(app, staff, 'nina', 'attendant');
  assert.equal((await attendant('POST', '/sales', { ...sale, useReserved: true })).status, 403);
  assert.equal((await staff('POST', '/sales', { ...sale, useReserved: true })).status, 201);
  assert.deepEqual(await stock(), [1, 1]);
  await staff('POST', `/orders/${id}/status`, { status: 'canceled' });
  assert.deepEqual(await stock(), [1, 0]);
});

test('comissão: fecha por técnico, lança a despesa, congela a ordem e o cancelamento desfaz', async () => {
  const { app, staff, id } = await setup();
  await newUser(app, staff, 'teo', 'technician', { commissionBps: 1000 });
  await staff('PUT', `/orders/${id}/technician`, { technicianId: 2 });
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'service', description: 'Reparo', quantity: 1, unitCents: 20000 }] });
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  const list = async (until = today) => (await staff<CommissionList>('GET', `/admin/commissions?until=${until}`)).data;
  assert.deepEqual((await list()).pending.map((p) => [p.name, p.totalCents, p.orders.length]), [['teo', 2000, 1]]);
  assert.equal((await list(addDays(today, -1))).pending.length, 0);
  const pay = { technicianId: 2, until: today, method: 'pix', totalCents: 2000 };
  assert.equal((await staff('POST', '/admin/commissions', { ...pay, totalCents: 1 })).status, 409);
  const paid = await staff<{ id: number }>('POST', '/admin/commissions', pay);
  assert.equal(paid.status, 201);
  assert.equal((await list()).pending.length, 0);
  const cash = async () => (await staff<CashDay>('GET', `/admin/cash/${today}`)).data.expenses.map((e) => [e.kind, e.amountCents, e.voided]);
  assert.deepEqual(await cash(), [['salaries', 2000, false]]);
  assert.equal((await staff('POST', `/admin/cash/${today}/expenses/1/void`)).status, 409);
  assert.equal((await staff('PUT', `/orders/${id}/technician`, { technicianId: null })).status, 409);
  // Reabrir e entregar de novo não gera outra comissão.
  await staff('POST', `/orders/${id}/status`, { status: 'repairing' });
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal((await list()).pending.length, 0);
  assert.equal((await staff<CommissionDetail>('GET', `/admin/commissions/${paid.data.id}`)).data.orders[0]!.commissionCents, 2000);
  assert.equal((await staff('POST', `/admin/commissions/${paid.data.id}/void`)).status, 200);
  assert.deepEqual([(await list()).pending.length, await cash()], [1, [['salaries', 2000, true]]]);
  // Comissão paga antes do sistema: sai da lista sem mexer no caixa.
  assert.equal((await staff('POST', '/admin/commissions', { ...pay, method: null })).status, 201);
  assert.equal((await cash()).length, 1);
});

test('fila de avisos: cada caso entra uma vez, some depois do aviso e volta no prazo', async () => {
  const db = openDb(':memory:');
  const app = createApp(db);
  const staff = client(app);
  await staff('POST', '/setup', admin);
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const create = async (steps: [string, object][] = []) => {
    const { data } = await staff<{ id: number }>('POST', '/orders', order);
    await staff('PUT', `/orders/${data.id}/items`, { items: [{ kind: 'service', description: 'Reparo', quantity: 1, unitCents: 10000 }] });
    for (const [path, body] of steps) await staff('POST', `/orders/${data.id}/${path}`, body);
    return data.id;
  };
  const queue = async () => (await staff<QueueItem[]>('GET', '/queue')).data.map((i) => `${i.kind} ${i.order?.id ?? `v${i.installment!.saleId}`}`);
  const ready = await create([['status', { status: 'ready' }]]);
  const quoted = await create([['quote', { action: 'send' }]]);
  const expired = await create([['quote', { action: 'send' }]]);
  db.prepare('UPDATE orders SET quote_until = ? WHERE id = ?').run(addDays(today, -1), expired);
  const debt = await create([['status', { status: 'delivered' }]]);
  const review = await create([['payments', { kind: 'payment', method: 'cash', amountCents: 10000 }], ['status', { status: 'delivered' }]]);
  db.prepare('UPDATE orders SET delivered_at = ? WHERE id IN (?, ?)').run(ago(4), debt, review);
  await staff('POST', '/sales', { customerId: 1, payments: [], installments: [{ due: today, amountCents: 5000 }, { due: addDays(today, 30), amountCents: 5000 }], items: [{ description: 'Fone', quantity: 1, unitCents: 10000 }] });
  assert.deepEqual(await queue(), [`ready ${ready}`, `quote ${quoted}`, `expired ${expired}`, 'installment v1', `debt ${debt}`, `review ${review}`]);
  assert.equal((await staff<{ queue: number }>('GET', '/dashboard')).data.queue, 6);
  await staff('POST', `/orders/${ready}/notices`, { kind: 'ready' });
  const told = await staff<OrderDetail>('POST', `/orders/${quoted}/notices`, { kind: 'quote', other: true });
  assert.match(told.data.events[0]!.message, /avisado por outro meio/);
  await staff('POST', '/sales/1/notices', {});
  await staff('POST', `/orders/${review}/notices`, { kind: 'review' });
  assert.deepEqual(await queue(), [`expired ${expired}`, `debt ${debt}`]);
  // Dois dias depois sem resposta, o orçamento volta. O pós-venda não volta nunca.
  db.prepare('UPDATE orders SET quote_sent_at = ?, ready_at = ? WHERE id IN (?, ?)').run(ago(5), ago(5), quoted, ready);
  db.prepare('UPDATE notices SET created_at = ?').run(ago(2));
  assert.deepEqual(await queue(), [`quote ${quoted}`, `expired ${expired}`, `debt ${debt}`]);
});

test('metas comparam o mês com os mesmos dias do anterior', async () => {
  const db = openDb(':memory:');
  const staff = client(createApp(db));
  await staff('POST', '/setup', admin);
  const sell = (cents: number) => staff<{ id: number }>('POST', '/sales', { payments: [{ method: 'cash', amountCents: cents }], items: [{ description: 'Fone', quantity: 1, unitCents: cents }] });
  for (const [day, cents] of [['2026-02-10', 1000], ['2026-02-28', 2000], ['2026-03-31', 4000]] as const) db.prepare('UPDATE sales SET day = ? WHERE id = ?').run(day, (await sell(cents)).data.id);
  assert.equal((await staff('PUT', '/admin/goals', { revenueCents: 8000, profitCents: 0, orders: 5 })).status, 200);
  const march = (await staff<GoalReport>('GET', '/admin/goals?month=2026-03')).data;
  assert.deepEqual([march.goals.revenueCents, march.current.revenueCents, march.previous.revenueCents, march.previousTo, march.running], [8000, 4000, 3000, '2026-02-28', false]);
  const now = (await staff<GoalReport>('GET', '/admin/goals')).data;
  assert.equal(now.running, true);
  assert.ok(now.previousTo < now.to && now.previousTo.slice(8) <= '31');
  assert.equal((await staff('GET', '/admin/goals?month=2026-13')).status, 400);
});

test('busca geral acha por número, nome sem acento, telefone, código e IMEI', async () => {
  const { staff } = await setup();
  await staff('POST', '/customers', { name: 'João Conceição', phone: '(11) 94444-0200' });
  await staff('POST', '/parts', { name: 'Película', sku: '7891234', quantity: 1, minQuantity: 0, costCents: 1, priceCents: 1000 });
  await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 1000 }], items: [{ description: 'Película', quantity: 1, unitCents: 1000, partId: 1 }], customerId: 2 });
  const find = async (q: string) => (await staff<SearchHit[]>('GET', `/search?q=${encodeURIComponent(q)}`)).data.map((h) => `${h.kind} ${h.id}`);
  assert.deepEqual(await find('#0001'), ['order 1', 'sale 1']);
  assert.deepEqual(await find('joao conc'), ['customer 2', 'sale 1']);
  assert.deepEqual(await find('94444 0200'), ['customer 2', 'sale 1']);
  assert.deepEqual(await find('pelicula'), ['sale 1', 'part 1']);
  assert.deepEqual(await find('7891234'), ['part 1']);
  assert.deepEqual(await find('snsecreto'), ['order 1']);
  assert.deepEqual([await find('%'), await find(''), await find('a_b')], [[], [], []]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bars, code128, internalCode, moduleDots } from '../shared/barcode.ts';
import { type CashDay, type CompanyInvoiceDetail, type CompanyList, discountOf, type Estimate, type EstimateList, type ImportEntry, movedCents, orderTotal, type OrderDetail, type Outside, type Part, type QueueItem, type Report, reportTotals, returnCents, type SaleDetail, type SearchHit, spreadCents, type TimeReport, type WarrantyReport } from '../shared/domain.ts';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import { admin, client, order } from './helpers.ts';

const today = localDay();
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
type Staff = ReturnType<typeof client>;
type Failure = { error?: string };
const start = async () => {
  const db = openDb(':memory:');
  const app = createApp(db);
  const staff = client(app);
  await staff('POST', '/setup', admin);
  return { db, app, staff };
};
const person = async (app: ReturnType<typeof createApp>, staff: Staff, permissions: string[], maxDiscountBps?: number) => {
  assert.equal((await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'attendant', permissions, maxDiscountBps })).status, 201);
  const user = client(app);
  await user('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  return user;
};
const part = async (staff: Staff, extra: object = {}) => (await staff<{ id: number }>('POST', '/parts', { name: 'Tela', sku: '', quantity: 5, minQuantity: 0, costCents: 3000, priceCents: 10_000, supplier: 'Central', ...extra })).data.id;
const report = async (staff: Staff) => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
const open = async (staff: Staff, extra: object = {}) => (await staff<{ id: number }>('POST', '/orders', { ...order, ...extra })).data.id;
/** Leva uma ordem até a entrega. */
const deliver = async (staff: Staff, id: number, items: object[]) => {
  assert.equal((await staff('PUT', `/orders/${id}/items`, { items })).status, 200);
  for (const action of ['send', 'approve']) assert.equal((await staff('POST', `/orders/${id}/quote`, { action })).status, 200);
  for (const status of ['ready', 'delivered']) assert.equal((await staff('POST', `/orders/${id}/status`, { status })).status, 200);
};
const service = (unitCents: number) => ({ kind: 'service', description: 'Reparo', quantity: 1, unitCents });

test('contas do desconto não perdem centavos', () => {
  assert.equal(discountOf({ discountBps: 1000, discountCents: 0 }, 9995), 1000);
  assert.equal(discountOf({ discountBps: 0, discountCents: 500 }, 300), 300);
  for (const [cents, weights] of [[100, [1, 1, 1]], [999, [333, 0, 667]], [7, [3, 3, 3]]] as const) {
    const parts = spreadCents(cents, [...weights]);
    assert.equal(parts.reduce((n, p) => n + p, 0), cents);
    if (cents <= weights.reduce<number>((n, w) => n + w, 0)) assert.ok(parts.every((p, i) => p >= 0 && p <= weights[i]!));
  }
  const line = { quantity: 3, unitCents: 1000, discountCents: 100 };
  assert.equal(returnCents({ ...line, returned: 0 }, 1) + returnCents({ ...line, returned: 1 }, 1) + returnCents({ ...line, returned: 2 }, 1), 2900);
});

test('código de barras segue o padrão', () => {
  assert.deepEqual(code128('AB'), [104, 33, 34, (104 + 33 + 68) % 103, 106]);
  assert.deepEqual(code128('1234')!.slice(0, 3), [105, 12, 34]);
  assert.deepEqual(code128('123')!.slice(0, 4), [105, 12, 100, 19]);
  assert.equal(code128('ção'), null);
  assert.equal(bars(code128('1234')!).width, 11 * 4 + 13);
  // Um EAN-13 cabe na menor etiqueta (36 mm livres) com barras de dois pontos, e na maior com três.
  const ean = bars(code128(internalCode(7))!).width;
  assert.equal(moduleDots(ean, 36), 2);
  assert.equal(moduleDots(ean, 56), 3);
  assert.ok(moduleDots(bars(code128('CODIGO-MUITO-LONGO-1234')!).width, 36) < 2);
  assert.equal(internalCode(1), '2000000000015');
  assert.match(internalCode(123456), /^2\d{12}$/);
});

test('desconto na ordem: limite por pessoa, só aumenta depois de enviado e chega ao relatório', async () => {
  const { app, staff } = await start();
  const id = await open(staff);
  const tech = await person(app, staff, ['discount'], 1000);
  const off = (who: Staff, body: object) => who<OrderDetail & Failure>('PUT', `/orders/${id}/discount`, body);
  assert.equal((await off(staff, { discountCents: 100 })).status, 409, 'sem itens não há o que descontar');
  await staff('PUT', `/orders/${id}/items`, { items: [service(10_000), { ...service(5000), quantity: 2 }] });
  const over = await off(tech, { discountBps: 1500 });
  assert.equal(over.status, 403);
  assert.match(over.data.error!, /seu limite é de 10%/);
  assert.equal((await off(tech, { discountCents: 2000 })).status, 200);
  assert.equal((await off(tech, { discountBps: 100, discountCents: 1 })).status, 400);
  // Com o total menor, os mesmos R$ 20 passariam do limite de quem edita.
  assert.equal((await tech('PUT', `/orders/${id}/items`, { items: [service(10_000)] })).status, 403);
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  assert.equal((await off(staff, { discountCents: 1000 })).status, 409, 'o cliente já viu');
  const { data: o } = await off(staff, { discountCents: 3000 });
  assert.equal(orderTotal(o), 17_000);
  await staff('POST', `/orders/${id}/quote`, { action: 'approve' });
  assert.equal((await staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'pix', amountCents: 17_001 })).status, 409);
  assert.equal((await staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'pix', amountCents: 17_000 })).status, 201);
  for (const status of ['ready', 'delivered']) await staff('POST', `/orders/${id}/status`, { status });
  assert.equal((await off(staff, { discountCents: 4000 })).status, 409);
  const r = await report(staff);
  assert.equal(r.billedCents, 17_000);
  assert.deepEqual(r.discounts.map((d) => ({ ...d })), [{ name: 'Ana', cents: 3000 }]);
  assert.equal((await person2(app)).status, 403);
  async function person2(a: typeof app) { await staff('POST', '/admin/users', { name: 'Lia', email: 'lia@loja.com', password: 'senha-forte', role: 'attendant', permissions: [] }); const u = client(a); await u('POST', '/login', { email: 'lia@loja.com', password: 'senha-forte' }); return u('PUT', `/orders/${id}/discount`, { discountCents: 1 }); }
});

test('escolha do cliente refaz a divisão do desconto', async () => {
  const { db, staff } = await start();
  const id = await open(staff);
  await staff('PUT', `/orders/${id}/items`, { items: [{ ...service(20_000), choice: 'Tela', chosen: true }, { ...service(10_000), choice: 'Tela' }, service(5000)] });
  await staff('PUT', `/orders/${id}/discount`, { discountBps: 1000 });
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  const o = (await staff<OrderDetail>('GET', `/orders/${id}`)).data;
  await staff('POST', `/orders/${id}/quote`, { action: 'approve', chosen: [o.items[1]!.id, o.items[2]!.id] });
  assert.equal(db.prepare('SELECT SUM(total_cents) n FROM order_lines WHERE order_id = ?').get(id)!.n, 13_500);
});

test('desconto na venda: vale o preço de tabela, e a devolução paga só o que foi cobrado', async () => {
  const { app, staff } = await start();
  const partId = await part(staff);
  const tech = await person(app, staff, ['discount', 'refund'], 1000);
  const sell = (who: Staff, unitCents: number, discountCents: number, paid: number) => who<{ id: number } & Failure>('POST', '/sales', { discountCents, payments: [{ method: 'cash', amountCents: paid }], items: [{ description: 'Tela', quantity: 2, unitCents, partId }] });
  assert.equal((await sell(tech, 10_000, 2100, 17_900)).status, 403);
  assert.equal((await sell(tech, 9500, 1100, 17_900)).status, 403, 'baixar o preço também conta');
  assert.equal((await sell(tech, 10_000, 2000, 20_000)).status, 400, 'o pagamento é sobre o valor com desconto');
  const { status, data: { id } } = await sell(tech, 10_000, 1999, 18_001);
  assert.equal(status, 201);
  const back = (await tech<SaleDetail>('POST', `/sales/${id}/returns`, { items: [{ itemId: (await tech<SaleDetail>('GET', `/sales/${id}`)).data.items[0]!.id, quantity: 1, restock: false }], reason: 'Falhou', method: 'cash' })).data;
  assert.equal(back.returns[0]!.valueCents, 9000);
  const rest = (await tech<SaleDetail>('POST', `/sales/${id}/returns`, { items: [{ itemId: back.items[0]!.id, quantity: 1, restock: true }], reason: '', method: 'cash' })).data;
  assert.equal(rest.returns.reduce((n, r) => n + r.valueCents, 0), 18_001);
  const r = await report(staff);
  assert.equal(r.salesCents, 0);
  assert.equal(r.discounts[0]!.cents, 1999);
  const { data: outside } = await staff<Outside>('GET', '/outside');
  assert.equal(outside.claims.length, 1, 'o que voltou com defeito espera o fornecedor');
  await staff('POST', `/claims/${outside.claims[0]!.id}/resolve`, { outcome: 'credited', creditCents: 2500 });
  assert.equal((await staff('POST', `/sales/${id}/returns/${back.returns[0]!.id}/void`)).status, 409);
  assert.equal((await report(staff)).recoveredCents, 2500);
});

test('sangria e reforço mudam a gaveta, não o lucro', async () => {
  const { staff } = await start();
  const path = `/admin/cash/${today}`;
  await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 10_000 }], items: [{ description: 'Capa', quantity: 1, unitCents: 10_000 }] });
  await staff('POST', `${path}/movements`, { kind: 'out', reason: 'Levado ao banco', amountCents: 6000 });
  const { data } = await staff<CashDay>('POST', `${path}/movements`, { kind: 'in', reason: 'Troco', amountCents: 2000 });
  assert.equal(movedCents(data.movements), -4000);
  await staff('POST', `${path}/movements/${data.movements[1]!.id}/void`);
  assert.equal((await staff('POST', `/admin/cash/${addDays(today, -1)}/movements`, { kind: 'in', reason: 'x', amountCents: 1 })).status, 409);
  const r = await report(staff);
  assert.equal(reportTotals(r).balance, 10_000);
  const closed = (await staff<CashDay>('POST', `${path}/closing`, { openingCents: 1000, countedCents: 5000 })).data;
  assert.equal(closed.closing!.expectedCents, 5000);
  assert.equal((await staff('POST', `${path}/movements`, { kind: 'in', reason: 'x', amountCents: 1 })).status, 409);
});

test('outra oficina: segura a entrega, vira custo na volta e paga pelo caixa', async () => {
  const { staff } = await start();
  const id = await open(staff);
  await staff('PUT', `/orders/${id}/items`, { items: [service(20_000)] });
  for (const action of ['send', 'approve']) await staff('POST', `/orders/${id}/quote`, { action });
  const job = { provider: 'Placa Certa', phone: '(11) 5555-0177', description: 'Reballing', costCents: 8000, due: addDays(today, -1) };
  const sent = await staff<OrderDetail>('POST', `/orders/${id}/outsourced`, job);
  assert.equal(sent.status, 201);
  assert.equal(sent.data.outsourced[0]!.providerPhone, job.phone);
  assert.equal((await staff('POST', `/orders/${id}/outsourced`, job)).status, 409);
  assert.deepEqual((await staff<{ outside: object }>('GET', '/dashboard')).data.outside, { count: 1, late: 1 });
  assert.equal((await staff('POST', `/orders/${id}/status`, { status: 'ready' })).status, 409);
  const x = sent.data.outsourced[0]!.id;
  assert.equal((await staff('POST', `/outsourced/${x}/pay`, { method: 'pix' })).status, 409);
  await staff('POST', `/outsourced/${x}/return`, { costCents: 9000 });
  assert.equal((await staff('POST', `/outsourced/${x}/pay`, { method: 'pix' })).status, 200);
  const r = await report(staff);
  assert.equal(r.outsourcedCents, 9000);
  assert.equal(reportTotals(r).profit, -9000, 'conta uma vez só');
  assert.equal(reportTotals(r).balance, -9000);
  const expense = (await staff<CashDay>('GET', `/admin/cash/${today}`)).data.expenses[0]!;
  assert.equal((await staff('POST', `/admin/cash/${today}/expenses/${expense.id}/void`)).status, 409);
  await staff('POST', `/outsourced/${x}/undo`);
  assert.equal(reportTotals(await report(staff)).balance, 0);
  assert.equal((await staff('POST', `/orders/${id}/status`, { status: 'ready' })).status, 200);
});

test('aparelho reserva: termo assinado, aviso e devolução', async () => {
  const { app, staff, db } = await start();
  const id = await open(staff);
  const loaner = (await staff<Outside>('POST', '/loaners', { name: 'Moto G reserva', serial: '123' })).data.loaners[0]!.id;
  const { data, status } = await staff<OrderDetail>('POST', `/orders/${id}/loans`, { loanerId: loaner, due: addDays(today, 2), condition: 'Sem riscos' });
  assert.equal(status, 201);
  const loan = data.loans[0]!.id;
  assert.equal((await staff('POST', `/orders/${await open(staff)}/loans`, { loanerId: loaner })).status, 409);
  const image = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString('base64')}`;
  assert.equal((await staff('POST', `/loans/${loan}/signature`, { name: 'Bia', image: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal((await staff('POST', `/loans/${loan}/signature`, { name: 'Bia', image })).status, 201);
  assert.equal((await client(app)('GET', `/loans/${loan}`)).status, 401);
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.length, 0);
  db.prepare('UPDATE loans SET due = ?, day = ?').run(addDays(today, -1), addDays(today, -9));
  const [item] = (await staff<QueueItem[]>('GET', '/queue')).data;
  assert.equal(item!.kind, 'loan');
  assert.equal(item!.order!.loaner, 'Moto G reserva');
  assert.equal((await staff('POST', `/orders/${id}/notices`, { kind: 'loan' })).status, 201);
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.length, 0);
  assert.equal((await staff('POST', '/admin/customers/1/erase')).status >= 400, true);
  assert.ok((await staff<OrderDetail>('POST', `/loans/${loan}/return`, { note: 'Tela riscada' })).data.loans[0]!.returnedDay);
  const pub = await app.request(`/api/public/${data.token}`);
  assert.doesNotMatch(await pub.text(), /Tela riscada/);
});

test('peça com defeito e custo da garantia', async () => {
  const { staff } = await start();
  const partId = await part(staff);
  const id = await open(staff);
  await deliver(staff, id, [{ kind: 'part', description: 'Tela', quantity: 1, unitCents: 10_000, partId }]);
  const { data: { id: again } } = await staff<{ id: number }>('POST', `/orders/${id}/warranty`, { reportedIssue: 'Tela falhou' });
  const claim = (body: object) => staff<OrderDetail & Failure>('POST', '/claims', { partId, quantity: 1, reason: 'Mancha', orderId: again, fromStock: false, ...body });
  assert.equal((await claim({})).status, 201, 'vale a peça da ordem original');
  assert.equal((await claim({})).status, 409, 'a mesma peça não entra duas vezes');
  await deliver(staff, again, [{ kind: 'part', description: 'Tela', quantity: 1, unitCents: 0, partId }]);
  const stock = async () => (await staff<Part[]>('GET', '/parts')).data[0]!.quantity;
  assert.equal(await stock(), 3);
  const found = (await staff<Outside>('GET', '/outside')).data.claims[0]!;
  await staff('POST', `/claims/${found.id}/resolve`, { outcome: 'replaced' });
  assert.equal(await stock(), 4);
  const w = (await staff<WarrantyReport>('GET', `/admin/warranties?from=${today}&to=${today}`)).data;
  assert.deepEqual([w.returns, w.partsCents, w.recoveredCents], [1, 3000, 3000]);
  assert.equal(w.suppliers[0]!.name, 'Central');
  await staff('POST', `/claims/${found.id}/undo`);
  await staff('POST', `/claims/${found.id}/undo`);
  assert.equal(await stock(), 3);
  assert.equal((await staff<Outside>('GET', '/outside')).data.claims.length, 0);
  // Defeito achado ainda na prateleira sai do estoque e do lucro.
  const before = reportTotals(await report(staff)).profit;
  await claim({ orderId: null, fromStock: true });
  assert.equal(await stock(), 2);
  assert.equal(reportTotals(await report(staff)).profit, before - 3000);
});

test('orçamento rápido vira ordem com o serviço combinado', async () => {
  const { db, staff } = await start();
  const body = { name: 'Rui Alves', phone: '(11) 95555-0133', deviceType: 'Celular', brand: 'Acme', model: 'Z', service: 'Troca de tela', priceCents: 35_000 };
  const first = (await staff<Estimate>('POST', '/estimates', body)).data;
  const second = (await staff<Estimate>('POST', '/estimates', { ...body, name: 'Lia' })).data;
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.length, 0, 'não cobra no mesmo dia');
  db.prepare('UPDATE estimates SET created_at = ?').run(ago(3));
  assert.deepEqual((await staff<QueueItem[]>('GET', '/queue')).data.map((i) => i.kind), ['estimate', 'estimate']);
  await staff('POST', `/estimates/${first.id}/notices`);
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.length, 1);
  const id = await open(staff, { estimateId: first.id });
  assert.equal(orderTotal((await staff<OrderDetail>('GET', `/orders/${id}`)).data), 35_000);
  assert.equal((await staff('POST', '/orders', { ...order, estimateId: first.id })).status, 409);
  await staff('POST', `/estimates/${second.id}/lost`, { reason: 'Achou caro' });
  assert.deepEqual({ ...(await staff<EstimateList>('GET', '/estimates')).data.recent }, { total: 2, converted: 1, lost: 1 });
  assert.equal((await staff<SearchHit[]>('GET', '/search?q=Lia')).data[0]!.kind, 'estimate');
  assert.equal((await staff<Estimate>('POST', `/estimates/${second.id}/reopen`)).data.status, 'open');
});

test('fatura de empresa junta ordens, recebe em partes e trava o que foi cobrado', async () => {
  const { staff } = await start();
  const ids = [await open(staff)];
  ids.push(await open(staff, { customer: undefined, customerId: 1 }));
  await staff('PUT', '/customers/1/billing', { days: 15 });
  for (const [i, id] of ids.entries()) await deliver(staff, id, [service((i + 1) * 10_000)]);
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.filter((i) => i.kind === 'debt').length, 0);
  const { accounts } = (await staff<CompanyList>('GET', '/companies')).data;
  assert.equal(accounts[0]!.openCents, 30_000);
  const due = addDays(today, 15);
  assert.equal((await staff('POST', '/companies/1/invoices', { until: today, due, totalCents: 1 })).status, 409);
  const { id } = (await staff<{ id: number }>('POST', '/companies/1/invoices', { until: today, due, totalCents: 30_000 })).data;
  assert.equal((await staff<QueueItem[]>('GET', '/queue')).data.filter((i) => i.kind === 'invoice').length, 1);
  assert.equal((await staff('POST', `/orders/${ids[0]}/status`, { status: 'repairing' })).status, 409);
  const pay = (amountCents: number) => staff<CompanyInvoiceDetail>('POST', `/company-invoices/${id}/payments`, { method: 'pix', installments: 1, amountCents });
  assert.equal((await pay(30_001)).status, 409);
  const partial = (await pay(15_000)).data;
  assert.deepEqual(partial.orders.map((o) => o.openCents), [0, 15_000]);
  assert.equal(partial.payments.length, 1);
  assert.equal((await staff('POST', `/company-invoices/${id}/void`)).status, 409);
  await staff('POST', `/company-invoices/${id}/payments/void`, { at: partial.payments[0]!.at });
  assert.equal((await pay(30_000)).data.openCents, 0);
  assert.equal((await staff<CashDay>('GET', `/admin/cash/${today}`)).data.payments.filter((p) => !p.voided).length, 2);
});

test('importação desfeita mantém o que já foi usado', async () => {
  const { staff } = await start();
  const old = await part(staff, { name: 'Bateria', sku: '1', costCents: 100, priceCents: 200 });
  const row = (line: number, name: string, sku: string) => ({ line, name, sku, quantity: 4, minQuantity: 0, costCents: 500, priceCents: 900, supplier: '' });
  const sent = await staff('POST', '/admin/import/parts', { check: false, update: true, rows: [row(2, 'Bateria', '1'), row(3, 'Cabo', '2'), row(4, 'Fonte', '3')] });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const cabo = (await staff<Part[]>('GET', '/parts')).data.find((p) => p.name === 'Cabo')!;
  assert.equal((await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 900 }], items: [{ description: 'Cabo', quantity: 1, unitCents: 900, partId: cabo.id }] })).status, 201);
  const [entry] = (await staff<ImportEntry[]>('GET', '/admin/imports?kind=parts')).data;
  assert.deepEqual((await staff('POST', `/admin/imports/${entry!.id}/undo`)).data, { removed: 1, restored: 1, kept: 1 });
  const left = (await staff<Part[]>('GET', '/parts')).data;
  assert.deepEqual(left.map((p) => p.name).sort(), ['Bateria', 'Cabo']);
  assert.equal(left.find((p) => p.id === old)!.priceCents, 200);
  assert.equal((await staff('POST', `/admin/imports/${entry!.id}/undo`)).status, 409);
});

test('tempo de conserto e códigos de etiqueta', async () => {
  const { db, staff } = await start();
  const id = await open(staff);
  await deliver(staff, id, [service(1000)]);
  db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(ago(4), id);
  db.prepare("UPDATE order_stages SET at = ? WHERE order_id = ? AND status = 'received'").run(ago(4), id);
  const t = (await staff<TimeReport>('GET', `/admin/times?from=${today}&to=${today}`)).data;
  assert.equal(t.delivered, 1);
  assert.equal(t.promiseDays, 4);
  assert.equal(Math.round(t.stages.find((s) => s.status === 'received')!.averageDays), 4);
  const partId = await part(staff);
  await staff('POST', '/parts/codes', { ids: [partId] });
  assert.equal((await staff<Part[]>('GET', '/parts')).data[0]!.sku, internalCode(partId));
});

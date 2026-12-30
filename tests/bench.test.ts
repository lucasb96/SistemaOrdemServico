import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustPrice, type Agenda, type Appointment, type AuditList, type BoardOrder, checkKey, checkLabel, checksFor, type Customer, type Dashboard, DEFAULT_TEXTS, fitsDevice, type OrderDetail, type OrderList, type Part, type PublicOrder, type QueueItem, type SearchHit, type Session, type SourceReport, type WarrantyList } from '../shared/domain.ts';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import { admin, client, order } from './helpers.ts';

const today = localDay();
type Staff = ReturnType<typeof client>;
type Failure = { error?: string };
const start = async () => {
  const db = openDb(':memory:');
  const app = createApp(db);
  const staff = client(app);
  await staff('POST', '/setup', admin);
  return { db, app, staff };
};
const person = async (app: ReturnType<typeof createApp>, staff: Staff, permissions: string[]) => {
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician', permissions });
  const user = client(app);
  await user('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  return user;
};
const open = async (staff: Staff, extra: object = {}) => (await staff<{ id: number }>('POST', '/orders', { ...order, ...extra })).data.id;
const detail = async (staff: Staff, id: number) => (await staff<OrderDetail>('GET', `/orders/${id}`)).data;
const status = (staff: Staff, id: number, to: string) => staff<Failure>('POST', `/orders/${id}/status`, { status: to });
const deliver = async (staff: Staff, id: number, unitCents: number) => {
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'service', description: 'Reparo', quantity: 1, unitCents }] });
  for (const action of ['send', 'approve']) await staff('POST', `/orders/${id}/quote`, { action });
  for (const to of ['ready', 'delivered']) assert.equal((await status(staff, id, to)).status, 200);
};

test('peça serve no modelo certo, e não nos parecidos', () => {
  const on = (fits: string, brand: string, model: string) => fitsDevice({ fits }, { brand, model });
  assert.ok(on('Galaxy A12, Galaxy A13', 'Samsung', 'galaxy a13'));
  assert.ok(on('A12', 'Samsung', 'Galaxy A12'));
  assert.ok(on('Galaxy A12', 'Samsung', 'A12'));
  assert.ok(on('iPhone 12', 'Apple', 'iPhone 12 128 GB'));
  assert.ok(on('Samsung Galaxy S23; Moto G52', 'Samsung', 'Galaxy S23'));
  assert.ok(!on('iPhone 12', 'Apple', 'iPhone 12 Pro'));
  assert.ok(!on('iPhone 12 Pro', 'Apple', 'iPhone 12'));
  assert.ok(!on('Galaxy A1', 'Samsung', 'Galaxy A12'));
  assert.ok(!on('', 'Apple', 'iPhone 12'));
  assert.ok(!on('iPhone 12', '', ''));
});

test('cálculo do reajuste', () => {
  const p = { priceCents: 10_000, costCents: 4000 };
  assert.equal(adjustPrice(p, { base: 'price', bps: 850, rounding: 'none' }), 10_850);
  assert.equal(adjustPrice(p, { base: 'price', bps: 850, rounding: 'whole' }), 10_900);
  assert.equal(adjustPrice(p, { base: 'price', bps: 850, rounding: 'ninety' }), 10_890);
  assert.equal(adjustPrice(p, { base: 'price', bps: 900, rounding: 'ninety' }), 10_990);
  assert.equal(adjustPrice(p, { base: 'cost', bps: 10_000, rounding: 'none' }), 8000);
  assert.equal(adjustPrice({ priceCents: 5000, costCents: 0 }, { base: 'cost', bps: 10_000, rounding: 'whole' }), 5000, 'sem custo o preço fica');
  assert.equal(adjustPrice({ priceCents: 50, costCents: 0 }, { base: 'price', bps: 0, rounding: 'ninety' }), 90);
});

test('reajuste em lote confere o preço visto, exige permissão e fica registrado', async () => {
  const { app, staff } = await start();
  const add = async (name: string, priceCents: number) => (await staff<{ id: number }>('POST', '/parts', { name, sku: '', quantity: 1, minQuantity: 0, costCents: 100, priceCents, fits: name === 'Tela' ? 'Galaxy A12' : '' })).data.id;
  const [a, b] = [await add('Tela', 10_000), await add('Cabo', 2000)];
  const adjust = (who: Staff, items: object[]) => who<Failure>('PUT', '/parts/prices', { rule: '+10% sobre o preço', items });
  assert.equal((await adjust(await person(app, staff, ['stock']), [{ id: a, from: 10_000, to: 11_000 }])).status, 403);
  assert.equal((await adjust(staff, [{ id: a, from: 10_000, to: 11_000 }, { id: b, from: 1999, to: 2200 }])).status, 409);
  const parts = async () => (await staff<Part[]>('GET', '/parts')).data;
  assert.equal((await parts()).find((p) => p.id === a)!.priceCents, 10_000, 'nada muda se uma falhar');
  assert.equal((await adjust(staff, [{ id: a, from: 10_000, to: 11_000 }, { id: b, from: 2000, to: 2200 }])).status, 200);
  assert.deepEqual((await parts()).map((p) => p.priceCents).sort((x, y) => x - y), [2200, 11_000]);
  assert.match((await staff<AuditList>('GET', '/admin/audit')).data.entries[0]!.message, /^Reajuste de 2 preços \(\+10% sobre o preço\)\. Tela: de R\$\s100,00 para R\$\s110,00/);
  assert.equal((await staff<SearchHit[]>('GET', '/search?q=a12')).data[0]!.title, 'Tela');
  await staff('PUT', `/parts/${a}`, { name: 'Tela', minQuantity: 0, costCents: 100, priceCents: 11_000 });
  assert.equal((await parts()).find((p) => p.id === a)!.fits, 'Galaxy A12', 'quem não envia os modelos não os apaga');
});

test('verificação por tipo de aparelho, com as listas antigas intactas', async () => {
  const { app, staff, db } = await start();
  const shop = async () => (await staff<Session>('GET', '/session')).data.shop;
  assert.deepEqual(checksFor((await shop()).checklists, 'Notebook'), ['screen', 'camera', 'sound', 'buttons', 'charging']);
  const old = await open(staff, { checklist: { screen: 'ok', camera: 'ok', sound: 'ok', buttons: 'ok', charging: 'ok' } });
  const lists = [{ device: '', checks: ['Tela e toque', 'Chip'] }, { device: 'Notebook', checks: ['Teclado', 'Webcam'] }];
  assert.equal((await (await person(app, staff, []))('PUT', '/admin/lists', { checklists: lists })).status, 403);
  for (const bad of [[lists[1]], [...lists, { device: 'NOTEBOOK', checks: ['X'] }], [{ device: '', checks: ['Chip', 'chip'] }], [{ device: '', checks: [] }]]) assert.equal((await staff('PUT', '/admin/lists', { checklists: bad })).status, 400);
  await staff('PUT', '/admin/lists', { checklists: lists });
  const now = await shop();
  assert.deepEqual(checksFor(now.checklists, ' notebook '), ['Teclado', 'Webcam']);
  assert.deepEqual(checksFor(now.checklists, 'Celular'), ['screen', 'Chip'], 'o teste que já existia continua com a mesma chave');
  assert.deepEqual(now.readyTexts, DEFAULT_TEXTS);
  assert.deepEqual([checkKey('tela e toque'), checkLabel('screen'), checkLabel('Webcam'), checkLabel('constructor')], ['screen', 'Tela e toque', 'Webcam', 'constructor']);
  assert.equal((await detail(staff, old)).checklist!.charging, 'ok');
  const id = await open(staff, { deviceType: 'Notebook', checklist: { Teclado: 'ok', Webcam: 'fail' } });
  assert.equal((await staff('PUT', `/orders/${id}/checklist/out`, { Teclado: 'ok' })).status, 400);
  assert.equal((await staff('PUT', `/orders/${id}/checklist/out`, { Teclado: 'talvez', Webcam: 'ok' })).status, 400);
  assert.equal((await staff('PUT', `/orders/${id}/checklist/out`, { Teclado: 'ok', Webcam: 'ok' })).status, 200);
  const after = (await staff<OrderDetail>('PUT', `/orders/${id}/checklist`, { Teclado: 'fail', Webcam: 'fail' })).data;
  assert.match(after.events[0]!.message, /Teclado: de funciona para com defeito$/);
  // Voltar ao original não deixa nada gravado.
  await staff('PUT', '/admin/lists', { checklists: [{ device: '', checks: ['Tela e toque', 'Câmera', 'Som e microfone', 'Botões', 'Carregamento'] }] });
  assert.equal(db.prepare('SELECT checklists FROM shop').get()!.checklists, '');
});

test('logo aceita só PNG e aparece para o cliente', async () => {
  const { app, staff } = await start();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await app.request('/api/logo')).status, 404);
  assert.equal((await staff('PUT', '/admin/logo', { image: 'data:image/png;base64,PHN2Zz4=' })).status, 400);
  assert.equal((await staff('PUT', '/admin/logo', { image: png.replace('png', 'svg+xml') })).status, 400);
  assert.equal((await client(app)('PUT', '/admin/logo', { image: png })).status, 401);
  assert.equal((await staff('PUT', '/admin/logo', { image: png })).status, 200);
  const sent = await app.request('/api/logo');
  assert.deepEqual([sent.status, sent.headers.get('content-type')], [200, 'image/png']);
  const { token } = await detail(staff, await open(staff));
  assert.ok((await client(app)<PublicOrder>('GET', `/public/${token}`)).data.shop.logo);
  assert.equal((await client(app)<Session>('GET', '/session')).data.shop.logo, '', 'a tela de entrada continua como era');
  await staff('DELETE', '/admin/logo');
  assert.equal((await app.request('/api/logo')).status, 404);
});

test('lugar do aparelho: busca, histórico interno e some na entrega', async () => {
  const { app, staff } = await start();
  const id = await open(staff, { shelf: 'Prateleira A3' });
  assert.equal((await staff<OrderList>('GET', '/orders?q=prateleira')).data.orders[0]!.id, id);
  await staff('PUT', `/orders/${id}/shelf`, { shelf: 'Gaveta 2' });
  const o = await detail(staff, id);
  assert.deepEqual([o.shelf, o.events[0]!.message, o.events[0]!.public], ['Gaveta 2', 'Guardado em: Gaveta 2', false]);
  assert.deepEqual((await staff('GET', '/shelves')).data, ['Gaveta 2']);
  const page = JSON.stringify((await client(app)('GET', `/public/${o.token}`)).data);
  assert.ok(!page.includes('Gaveta'), 'o cliente não vê o lugar');
  await deliver(staff, id, 1000);
  assert.equal((await detail(staff, id)).shelf, '');
  assert.equal((await staff('PUT', `/orders/${id}/shelf`, { shelf: 'X' })).status, 409);
});

test('quadro mostra as abertas com o tempo na etapa', async () => {
  const { app, staff, db } = await start();
  const [a, b, c] = [await open(staff), await open(staff, { dueDate: today }), await open(staff)];
  await deliver(staff, c, 1000);
  const tech = await person(app, staff, []);
  await staff('PUT', `/orders/${a}/technician`, { technicianId: 2 });
  await status(staff, b, 'diagnosing');
  db.prepare("UPDATE order_stages SET at = '2026-01-02T12:00:00.000Z' WHERE order_id = ?").run(a);
  const board = (await staff<BoardOrder[]>('GET', '/board')).data;
  assert.deepEqual(board.map((o) => o.id), [b, a], 'quem tem data vem antes');
  assert.equal(board[1]!.since, '2026-01-02T12:00:00.000Z');
  assert.deepEqual((await tech<BoardOrder[]>('GET', '/board?mine=1')).data.map((o) => o.id), [a]);
});

test('laudo técnico fica na ordem, fora do link, e sai quando o cliente pede para apagar', async () => {
  const { app, staff } = await start();
  const id = await open(staff);
  assert.equal((await detail(staff, id)).report, null);
  assert.equal((await staff('PUT', `/orders/${id}/report`, { text: '' })).status, 400);
  const { data: o } = await staff<OrderDetail>('PUT', `/orders/${id}/report`, { text: 'Oxidação na placa', verdict: 'uneconomical' });
  assert.deepEqual(o.report, { text: 'Oxidação na placa', verdict: 'uneconomical', day: today, author: 'Ana' });
  assert.ok(!JSON.stringify((await client(app)('GET', `/public/${o.token}`)).data).includes('Oxidação'));
  await status(staff, id, 'canceled');
  assert.equal((await staff('POST', `/admin/customers/${o.customer.id}/erase`)).status, 200);
  const after = await detail(staff, id);
  assert.deepEqual([after.report, after.shelf], [null, '']);
});

test('consulta de garantias junta consertos e vendas', async () => {
  const { staff, db } = await start();
  const ids = [await open(staff), await open(staff), await open(staff), await open(staff)];
  for (const id of ids) await deliver(staff, id, 1000);
  const until = (id: number, days: number) => db.prepare('UPDATE orders SET warranty_until = ? WHERE id = ?').run(addDays(today, days), id);
  until(ids[0]!, 60); until(ids[1]!, 0); until(ids[2]!, -1); until(ids[3]!, -91);
  await staff('POST', '/sales', { warrantyDays: 10, payments: [{ method: 'cash', amountCents: 3000 }], items: [{ description: 'Fone', quantity: 1, unitCents: 3000 }] });
  const list = async (query: string) => (await staff<WarrantyList>('GET', `/warranties?${query}`)).data;
  const active = await list('state=active');
  assert.deepEqual(active.counts, { active: 3, soon: 2, expired: 1 });
  assert.deepEqual(active.items.map((i) => `${i.kind}${i.id}`), [`order${ids[1]}`, 'sale1', `order${ids[0]}`]);
  assert.deepEqual((await list('state=expired')).items.map((i) => i.id), [ids[2]]);
  assert.deepEqual((await list('q=fone')).items.map((i) => i.kind), ['sale']);
  assert.equal((await list('q=95555-0100')).items.length, 2);
  assert.equal((await staff('GET', '/warranties?state=outra')).status, 400);
});

test('horário marcado: agenda, aviso, painel, ordem e exclusão dos dados', async () => {
  const { staff } = await start();
  const base = { kind: 'shop', name: 'Bia Souza', phone: '11955550100', day: addDays(today, 1), time: '14:30', deviceType: 'Celular', model: 'X', notes: 'Tela' };
  const add = (extra: object) => staff<Appointment & Failure>('POST', '/appointments', { ...base, ...extra });
  assert.equal((await add({ kind: 'visit' })).status, 400, 'visita precisa de endereço');
  assert.equal((await add({ time: '24:10' })).status, 400);
  assert.equal((await add({ technicianId: 99 })).status, 400);
  const { data: a } = await add({});
  await add({ kind: 'visit', address: 'Rua A, 1', day: addDays(today, 3), phone: '11955550999', name: 'Leo' });
  const queue = async () => (await staff<QueueItem[]>('GET', '/queue')).data.filter((q) => q.kind === 'appointment').map((q) => q.appointment!.id);
  assert.deepEqual(await queue(), [a.id], 'só hoje e amanhã');
  await staff('POST', `/appointments/${a.id}/notices`);
  assert.deepEqual(await queue(), []);
  const moved = (await staff<Appointment>('PUT', `/appointments/${a.id}`, { ...base, day: today })).data;
  assert.equal(moved.notifiedAt, null, 'remarcar pede outro aviso');
  assert.deepEqual((await staff<Dashboard>('GET', '/dashboard')).data.appointments.map((x) => x.id), [a.id]);
  assert.equal((await staff<Agenda>('GET', '/agenda')).data.appointments.length, 2);
  await staff('POST', `/appointments/${a.id}/status`, { status: 'missed' });
  assert.equal((await staff<Appointment>('PUT', `/appointments/${a.id}`, { ...base, day: addDays(today, 2) })).data.status, 'open');
  const id = await open(staff, { appointmentId: a.id });
  const used = (await staff<Appointment>('GET', `/appointments/${a.id}`)).data;
  assert.deepEqual([used.status, used.orderId], ['done', id]);
  assert.equal((await staff('POST', '/orders', { ...order, appointmentId: a.id })).status, 409);
  assert.equal((await staff('POST', `/appointments/${a.id}/status`, { status: 'canceled' })).status, 409);
  await status(staff, id, 'canceled');
  await staff('POST', `/admin/customers/${(await detail(staff, id)).customer.id}/erase`);
  assert.deepEqual((await staff<Agenda>('GET', `/agenda?from=${today}`)).data.appointments.map((x) => x.name), ['Leo']);
});

test('origem dos clientes soma ordens, vendas e devoluções', async () => {
  const { staff } = await start();
  const who = (name: string, source: string) => ({ customer: { name, phone: '(11) 95555-0100', source }, samePhone: true });
  await deliver(staff, await open(staff, who('Bia', 'Instagram')), 10_000);
  await open(staff, who('Leo', ''));
  const { data: sale } = await staff<{ id: number }>('POST', '/sales', { ...who('Rui', 'Google'), payments: [{ method: 'cash', amountCents: 6000 }], items: [{ description: 'Fone', quantity: 2, unitCents: 3000 }] });
  const { items } = (await staff<{ items: { id: number }[] }>('GET', `/sales/${sale.id}`)).data;
  await staff('POST', `/sales/${sale.id}/returns`, { items: [{ itemId: items[0]!.id, quantity: 1, restock: false }], reason: '', method: 'cash' });
  const { data: r } = await staff<SourceReport>('GET', `/admin/sources?from=${today}&to=${today}`);
  assert.deepEqual(r.sources.map((s) => [s.name, s.customers, s.orders, s.sales, s.billedCents]), [['Instagram', 1, 1, 0, 10_000], ['Google', 1, 0, 1, 3000], ['Não informado', 1, 0, 0, 0]]);
  assert.equal(r.unknown, 1);
  // Juntar cadastros não perde a origem.
  await staff('POST', '/admin/customers/merge', { keep: 2, remove: 1 });
  assert.equal((await staff<{ customer: Customer }>('GET', '/customers/2')).data.customer.source, 'Instagram');
});

import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { createBackups } from '../server/backup.ts';
import { migrate, openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import {
  type Agenda, type BackupStatus, type CashDay, cashTotals, type Customer, type Dashboard, type OrderDetail, type OrderSummary, type Part, type Permission, type ProfitReport, type PublicOrder,
  type Report, type Role, type Sale, type SaleDetail, type SaleList, type ShoppingList, type UsedDetail, type UsedDevice, type User,
} from '../shared/domain.ts';
import { admin, client, items, order, setup } from './helpers.ts';

const today = localDay();
type Staff = Awaited<ReturnType<typeof setup>>['staff'];
const part = { name: 'Película', sku: '', quantity: 5, minQuantity: 1, costCents: 500, priceCents: 3000 };
const report = async (staff: Staff) => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
const stock = async (staff: Staff, id = 1) => (await staff<Part[]>('GET', '/parts')).data.find((p) => p.id === id)!.quantity;
const cash = async (staff: Staff) => cashTotals((await staff<CashDay>('GET', `/admin/cash/${today}`)).data, 'cash').balance;
const join1 = async (app: ReturnType<typeof createApp>, staff: Staff, role: Role, permissions?: Permission[]) => {
  const email = `${role}@loja.com`;
  assert.equal((await staff('POST', '/admin/users', { name: role, email, password: 'senha-forte', role, ...(permissions && { permissions }) })).status, 201);
  const person = client(app);
  await person('POST', '/login', { email, password: 'senha-forte' });
  return person;
};
const film = (quantity = 1, unitCents = 3000) => ({ description: 'Película', quantity, unitCents, partId: 1 });
const sell = (staff: Staff, body: object) => staff<{ id: number; error?: string }>('POST', '/sales', body);

test('venda guarda cliente e garantia, e a busca encontra por número, nome, telefone e produto', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', part);
  const { data } = await sell(staff, { payments: [{ method: 'cash', amountCents: 3000 }], items: [film()], customer: { name: 'Rui Prado', phone: '(11) 94444-0100' }, warrantyDays: 30 });
  await sell(staff, { payments: [{ method: 'pix', amountCents: 1500 }], items: [{ description: 'Cabo 100%', quantity: 1, unitCents: 1500 }] });
  const sale = (await staff<SaleDetail>('GET', `/sales/${data.id}`)).data;
  assert.deepEqual([sale.customerName, sale.warrantyUntil], ['Rui Prado', addDays(today, 30)]);
  assert.equal((await staff<SaleDetail>('GET', '/sales/2')).data.warrantyUntil, addDays(today, 90), 'sem informar, vale a garantia da loja');
  const search = async (q: string) => (await staff<SaleList>('GET', `/sales?q=${encodeURIComponent(q)}`)).data.sales.map((s) => s.id);
  assert.deepEqual([await search(''), await search('#1'), await search('rui'), await search('94444'), await search('0%'), await search('zzz')], [[2, 1], [1], [1], [1], [2], []]);
  assert.equal((await staff<{ sales: Sale[] }>('GET', `/customers/${sale.customerId}`)).data.sales.length, 1);
  const again = await sell(staff, { payments: [{ method: 'cash', amountCents: 3000 }], items: [film()], customer: { name: 'Outro', phone: '11944440100' } });
  assert.equal(again.status, 409);
  assert.equal(await stock(staff), 4, 'telefone repetido não deixa a venda pela metade');
  // Juntar cadastros leva as vendas junto.
  await sell(staff, { payments: [{ method: 'cash', amountCents: 3000 }], items: [film()], customer: { name: 'Rui P.', phone: '11944440100' }, samePhone: true });
  assert.equal((await staff('POST', '/admin/customers/merge', { keep: sale.customerId, remove: sale.customerId! + 1 })).status, 200);
  assert.equal((await staff<{ sales: Sale[] }>('GET', `/customers/${sale.customerId}`)).data.sales.length, 2);
});

test('devolução: volta ao estoque ou vira perda, sai do caixa e não passa do que foi vendido', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', part);
  await sell(staff, { payments: [{ method: 'cash', amountCents: 9000 }], items: [film(3)] });
  const [item] = (await staff<SaleDetail>('GET', '/sales/1')).data.items;
  const giveBack = (quantity: number, restock: boolean, method: string | null = 'cash') => staff<SaleDetail>('POST', '/sales/1/returns', { items: [{ itemId: item!.id, quantity, restock }], reason: 'Defeito', method });
  assert.equal((await giveBack(1, true, null)).status, 400, 'precisa dizer como o dinheiro volta');
  assert.equal((await giveBack(4, true)).status, 409);
  assert.equal(await stock(staff), 2, 'nada pela metade');
  assert.equal((await giveBack(1, true)).status, 201);
  const { data } = await giveBack(1, false);
  assert.deepEqual([data.items[0]!.returned, data.returns.length, await stock(staff), await cash(staff)], [2, 2, 3, 3000]);
  const r = await report(staff);
  assert.deepEqual([r.salesCents, r.salesCostCents, r.received], [3000, 1000, [{ method: 'cash', cents: 3000 }]], 'a peça com defeito continua como custo');
  assert.equal((await giveBack(2, true)).status, 409);
  assert.equal((await staff('POST', '/sales/1/void')).status, 409, 'venda com devolução não é cancelada direto');
  assert.equal((await staff('POST', '/sales/1/returns/1/void')).status, 200);
  assert.equal((await staff('POST', '/sales/1/returns/1/void')).status, 409);
  assert.deepEqual([await stock(staff), await cash(staff)], [2, 6000]);
  await staff('POST', `/admin/cash/${today}/closing`, { openingCents: 0, countedCents: 6000 });
  assert.equal((await giveBack(1, true)).status, 409, 'caixa fechado');
  assert.equal((await staff('GET', `/admin/profit?from=${today}&to=${today}`)).status, 200);
});

test('troca: o crédito paga a venda nova, a diferença é cobrada ou devolvida, e cancelar desfaz os dois lados', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', part);
  await staff('POST', '/parts', { ...part, name: 'Carregador', costCents: 2000, priceCents: 8000 });
  await sell(staff, { payments: [{ method: 'cash', amountCents: 3000 }], items: [film()], customer: { name: 'Rui', phone: '11944440100' } });
  const itemId = (await staff<SaleDetail>('GET', '/sales/1')).data.items[0]!.id;
  const exchange = { saleId: 1, items: [{ itemId, quantity: 1, restock: true }], reason: 'Modelo errado' };
  const charger = { description: 'Carregador', quantity: 1, unitCents: 8000, partId: 2 };
  assert.equal((await sell(staff, { payments: [{ method: 'pix', amountCents: 8000 }], items: [charger], exchange })).status, 400, 'o crédito precisa ser descontado');
  const { data } = await sell(staff, { payments: [{ method: 'pix', amountCents: 5000 }], items: [charger], exchange });
  const swapped = (await staff<SaleDetail>('GET', `/sales/${data.id}`)).data;
  assert.deepEqual([swapped.creditCents, swapped.exchangeOf, swapped.customerName], [3000, 1, 'Rui']);
  let r = await report(staff);
  assert.deepEqual([r.salesCents, r.salesCostCents], [8000, 2000]);
  assert.deepEqual([await stock(staff), await stock(staff, 2)], [5, 4]);
  assert.equal((await staff('POST', '/sales/1/returns/1/void')).status, 409);
  assert.equal((await staff('POST', `/sales/${data.id}/void`)).status, 200);
  assert.deepEqual([await stock(staff), await stock(staff, 2), await cash(staff)], [4, 5, 3000]);
  // Produto mais barato: a diferença volta para o cliente.
  const cheap = { description: 'Cabo', quantity: 1, unitCents: 1000 };
  assert.equal((await sell(staff, { payments: [], items: [cheap], exchange })).status, 400, 'falta dizer como devolver');
  assert.equal((await sell(staff, { payments: [], items: [cheap], exchange: { ...exchange, method: 'cash' } })).status, 201);
  assert.equal(await cash(staff), 1000);
  r = await report(staff);
  assert.deepEqual([r.salesCents, r.received], [1000, [{ method: 'cash', cents: 1000 }]]);
  const sheet = await staff('GET', `/admin/reports?from=${today}&to=${today}`);
  assert.equal(sheet.status, 200);
});

test('permissões: cada pessoa só faz o que foi marcado, e o administrador faz tudo', async () => {
  const { app, staff, id } = await setup();
  await staff('POST', '/parts', part);
  await staff('PUT', `/orders/${id}/items`, { items });
  await staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'cash', amountCents: 1000 });
  const attendant = await join1(app, staff, 'attendant');
  const status = async (person: Staff, method: string, path: string, body?: object) => (await person(method, path, body)).status;
  const priced = { ...part, priceCents: 1 };
  const all = (person: Staff) => Promise.all([
    status(person, 'POST', `/orders/${id}/payments`, { kind: 'refund', method: 'cash', amountCents: 1 }),
    status(person, 'PUT', '/parts/1', priced), status(person, 'POST', '/parts/1/movements', { delta: 1, reason: 'Compra' }),
    status(person, 'POST', '/services', { name: 'Limpeza', priceCents: 1 }), status(person, 'POST', '/used', {}), status(person, 'GET', `/admin/cash/${today}`), status(person, 'GET', `/admin/reports?from=${today}&to=${today}`),
  ]);
  assert.deepEqual(await all(attendant), [403, 403, 403, 403, 403, 403, 403]);
  assert.equal((await sell(attendant, { payments: [{ method: 'cash', amountCents: 100 }], items: [film(1, 100)] })).status, 201, 'atendente vem com desconto liberado');
  assert.ok(!(await staff<{ name: string }[]>('GET', '/team')).data.some((p) => p.name === 'attendant'), 'atendente não é responsável por conserto');

  const technician = await join1(app, staff, 'technician', ['cash', 'refund']);
  assert.equal((await sell(technician, { payments: [{ method: 'cash', amountCents: 100 }], items: [film(1, 100)] })).status, 403);
  assert.deepEqual([await status(technician, 'GET', `/admin/cash/${today}`), await status(technician, 'POST', '/sales/1/void'), await status(technician, 'GET', '/admin/users')], [200, 200, 403]);
  assert.equal(await status(technician, 'POST', `/admin/cash/${today}/closing`, { openingCents: 0, countedCents: 0 }), 201);
  assert.equal(await status(technician, 'DELETE', `/admin/cash/${today}/closing`), 403, 'reabrir continua com o administrador');
  await staff('DELETE', `/admin/cash/${today}/closing`);

  const users = (await staff<User[]>('GET', '/admin/users')).data;
  const target = users.find((u) => u.role === 'attendant')!;
  assert.deepEqual(target.permissions, ['discount']);
  await staff('PUT', `/admin/users/${target.id}`, { name: target.name, email: target.email, role: 'attendant', active: true, permissions: ['stock'] });
  assert.equal(await status(attendant, 'POST', '/parts/1/movements', { delta: 1, reason: 'Compra' }), 201, 'vale na hora, sem entrar de novo');
  assert.equal(await status(attendant, 'PUT', '/parts/1', priced), 403, 'estoque não inclui preço');
  assert.equal(await status(attendant, 'PUT', '/parts/1', { ...part, minQuantity: 3 }), 200);
  const log = (await staff<{ entries: { message: string }[] }>('GET', '/admin/audit?area=users')).data.entries[0]!.message;
  assert.match(log, /Permissões: de vender abaixo.* para dar entrada/);
});

test('atualização mantém o que os técnicos já podiam e os vínculos dos usuários', () => {
  const db = openDb(':memory:', 7);
  db.exec(`INSERT INTO users (id, name, email, password_hash, role) VALUES (1, 'Ana', 'a@a.com', 'x', 'admin'), (2, 'Téo', 't@a.com', 'x', 'technician');
    INSERT INTO sales (id, user_id, note, day, created_at) VALUES (1, 2, '', '2026-01-02', '2026-01-02T10:00:00Z');`);
  migrate(db);
  const rows = (db as DatabaseSync).prepare('SELECT role, permissions FROM users ORDER BY id').all().map((r) => [r.role, r.permissions]);
  assert.deepEqual(rows, [['admin', '[]'], ['technician', '["refund","discount","prices","stock"]']]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.throws(() => db.exec("UPDATE users SET role = 'dono'"));
  assert.equal(db.prepare('SELECT warranty_until w FROM sales').get()!.w, null, 'venda antiga não ganha garantia');
});

test('orçamento vence: o link para de aceitar, a loja renova e o Painel avisa', async () => {
  const db = openDb(':memory:');
  const app = createApp(db);
  const staff = client(app);
  await staff('POST', '/setup', admin);
  const { id } = (await staff<{ id: number }>('POST', '/orders', order)).data;
  await staff('PUT', `/orders/${id}/items`, { items });
  const quote = async (action: string) => (await staff<OrderDetail>('POST', `/orders/${id}/quote`, { action })).data;
  const sent = await quote('send');
  assert.equal(sent.quoteUntil, addDays(today, 7));
  const guest = client(app);
  const decide = async () => (await guest('POST', `/public/${sent.token}/decision`, { decision: 'approved', name: 'Bia', version: 1 })).status;
  const waiting = async () => (await staff<Dashboard>('GET', '/dashboard')).data.waiting.length;
  assert.equal(await waiting(), 0);
  db.prepare('UPDATE orders SET quote_until = ?').run(addDays(today, -1));
  assert.equal(await waiting(), 1);
  assert.equal((await guest<PublicOrder>('GET', `/public/${sent.token}`)).data.quoteUntil, addDays(today, -1));
  assert.equal(await decide(), 409);
  assert.equal((await quote('renew')).quoteUntil, addDays(today, 7));
  assert.equal(await decide(), 200);
  assert.equal((await staff('POST', `/orders/${id}/quote`, { action: 'renew' })).status, 409);
  // Sem validade configurada, nunca vence. E a loja pode aceitar um vencido.
  const shop = (await staff<{ shop: object }>('GET', '/session')).data.shop;
  await staff('PUT', '/admin/shop', { ...shop, pixKeyType: 'cnpj', quoteDays: 0 });
  await quote('reopen');
  assert.equal((await quote('send')).quoteUntil, null);
  db.prepare('UPDATE orders SET quote_until = ?').run(addDays(today, -1));
  assert.equal((await quote('approve')).quoteStatus, 'approved');
});

test('lista de compras junta estoque baixo e ordens, e a chegada dá baixa no pedido', async () => {
  const { staff, id } = await setup();
  await staff('POST', '/parts', { ...part, quantity: 2, minQuantity: 1, supplier: 'Central' }); // sobra
  await staff('POST', '/parts', { ...part, name: 'Tela', quantity: 1, minQuantity: 0 });
  const list = async () => (await staff<ShoppingList>('GET', '/shopping')).data.items.map((i) => [i.name, i.suggested, i.orderedQuantity, i.orders]);
  assert.deepEqual(await list(), []);
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'part', description: 'Tela', quantity: 3, unitCents: 100, partId: 2 }] });
  assert.deepEqual(await list(), [], 'orçamento sem aprovação não vira compra');
  for (const action of ['send', 'approve']) await staff('POST', `/orders/${id}/quote`, { action });
  await staff('POST', '/parts/1/movements', { delta: -1, reason: 'Perda' });
  assert.deepEqual(await list(), [['Película', 1, 0, []], ['Tela', 3, 0, [id]]]);
  await staff('POST', '/shopping/ordered', { parts: [{ id: 2, quantity: 3 }] });
  assert.deepEqual((await list())[1], ['Tela', 0, 3, [id]]);
  await staff('POST', '/parts/entries', { reason: 'Compra', items: [{ partId: 2, quantity: 2 }] });
  assert.deepEqual((await list())[1], ['Tela', 0, 1, []], 'falta chegar uma');
  await staff('POST', '/shopping/ordered', { parts: [{ id: 2, quantity: 0 }] });
  assert.deepEqual((await list())[1], ['Tela', 1, 0, []]);
  // Peça só anotada na ordem.
  const other = (await staff<{ id: number }>('POST', '/orders', order)).data.id;
  const wait = (description: string) => staff('POST', `/orders/${other}/status`, { status: 'waiting_part', part: { description, supplier: 'Sul Peças', eta: null } });
  await wait('Flex raro');
  await staff('POST', '/shopping/ordered', { orders: [{ id: other, ordered: true }] });
  assert.deepEqual((await list()).at(-1), ['Flex raro', 0, 1, [other]]);
  await wait('Flex comum');
  assert.deepEqual((await list()).at(-1), ['Flex comum', 1, 0, [other]], 'outra peça é outro pedido');
  await staff('PUT', '/suppliers', { name: 'Central', phone: '(11) 3333-0100' });
  assert.deepEqual((await staff<ShoppingList>('PUT', '/suppliers', { name: 'CENTRAL', phone: '(11) 3333-0200' })).data.suppliers, [{ name: 'Central', phone: '(11) 3333-0200' }]);
});

test('agenda mostra a semana, os atrasos e o que não tem data, sem os prontos', async () => {
  const { staff, id } = await setup();
  const create = async (dueDate: string | null) => (await staff<{ id: number }>('POST', '/orders', { ...order, dueDate, technicianId: 1 })).data.id;
  const late = await create(addDays(today, -3));
  const soon = await create(addDays(today, 6));
  const ready = await create(today);
  await create(addDays(today, 7));
  await staff('POST', `/orders/${ready}/status`, { status: 'ready' });
  const { data } = await staff<Agenda>('GET', '/agenda');
  assert.deepEqual([data.from, data.to, data.team.length], [today, addDays(today, 6), 1]);
  assert.deepEqual(data.orders.map((o: OrderSummary) => o.id), [id, late, soon]);
  assert.equal(data.orders[1]!.technicianId, 1);
  assert.equal((await staff('GET', '/agenda?from=ontem')).status, 400);
  // Remarcar pela agenda fica no histórico interno da ordem.
  assert.equal((await staff('PUT', `/orders/${late}/due`, { dueDate: 'amanhã' })).status, 400);
  const moved = (await staff<OrderDetail>('PUT', `/orders/${late}/due`, { dueDate: today })).data;
  assert.deepEqual([moved.dueDate, moved.events.filter((e) => e.message.startsWith('Previsão de entrega')).length], [today, 1]);
});

test('usado: compra sai do caixa, gastos somam ao custo, e venda, devolução e cancelamento acompanham', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', { ...part, name: 'Bateria', costCents: 5000 });
  const device = { deviceType: 'Celular', brand: 'Apple', model: 'iPhone 11', serial: '35-6789 0123', condition: 'Riscos', accessories: '', priceCents: 150_000, buyCents: 80_000, method: 'cash', document: '529.982.247-25' };
  const buy = (body: object) => staff<{ id: number }>('POST', '/used', { ...device, customer: { name: 'Rui', phone: '11944440100' }, ...body });
  assert.equal((await buy({ document: '123' })).status, 400);
  assert.equal((await buy({})).status, 201);
  assert.equal((await buy({ serial: '3567890123', samePhone: true })).status, 409, 'mesma série, escrita de outro jeito');
  assert.equal((await staff<Customer[]>('GET', '/customers?q=Rui')).data.length, 1, 'a recusa não deixa cadastro solto');
  assert.equal(await cash(staff), -80_000);
  const day = (await staff<CashDay>('GET', `/admin/cash/${today}`)).data;
  assert.equal((await staff('POST', `/admin/cash/${today}/expenses/${day.expenses[0]!.id}/void`)).status, 409, 'só se cancela em Usados');

  const add = (body: object) => staff<UsedDetail>('POST', '/used/1/costs', body);
  await add({ kind: 'part', partId: 1, quantity: 1 });
  const { data } = await add({ kind: 'other', description: 'Polimento', amountCents: 2000, method: null });
  assert.deepEqual([data.costsCents, data.seller.document, await stock(staff), await cash(staff)], [7000, '529.982.247-25', 4, -80_000]);
  assert.equal((await staff('POST', '/used/1/cancel')).status, 409, 'com gastos lançados');
  assert.equal((await staff<UsedDetail>('POST', `/used/1/costs/${data.costs[0]!.id}/remove`)).data.costsCents, 2000);
  assert.equal(await stock(staff), 5);

  const line = { description: 'Celular Apple iPhone 11, usado, série 35-6789 0123', quantity: 1, unitCents: 150_000, deviceId: 1 };
  assert.equal((await sell(staff, { payments: [{ method: 'pix', amountCents: 300_000 }], items: [{ ...line, quantity: 2 }] })).status, 400);
  await sell(staff, { payments: [{ method: 'pix', amountCents: 150_000 }], items: [line] });
  assert.equal((await sell(staff, { payments: [{ method: 'pix', amountCents: 150_000 }], items: [line] })).status, 409);
  const used = async () => (await staff<UsedDevice[]>('GET', '/used')).data[0]!;
  assert.deepEqual([(await used()).saleId, (await used()).soldCents], [1, 150_000]);
  const r = await report(staff);
  assert.deepEqual([r.salesCents, r.salesCostCents, r.expenses], [150_000, 82_000, [{ kind: 'devices', cents: 80_000 }]]);
  assert.equal((await add({ kind: 'other', description: 'Tarde demais', amountCents: 1, method: null })).status, 409);

  const itemId = (await staff<SaleDetail>('GET', '/sales/1')).data.items[0]!.id;
  await staff('POST', '/sales/1/returns', { items: [{ itemId, quantity: 1, restock: false }], method: 'pix' });
  assert.equal((await used()).saleId, null, 'volta para a loja mesmo com defeito');
  assert.equal((await report(staff)).salesCostCents, 0);
  await sell(staff, { payments: [{ method: 'pix', amountCents: 150_000 }], items: [line] });
  assert.equal((await staff('POST', '/sales/1/returns/1/void')).status, 409, 'já foi vendido de novo');
  await staff('POST', '/sales/2/void');
  assert.equal((await staff('POST', '/used/1/cancel')).status, 409, 'já passou por venda');

  await buy({ serial: 'OUTRO-9999', samePhone: true, customer: undefined, customerId: 2 });
  assert.equal((await staff('POST', '/used/2/cancel')).status, 200);
  assert.equal(await cash(staff), -80_000, 'cancelar a compra devolve o dinheiro ao caixa');
});

test('lucro por serviço, produto e marca, com as devoluções e as peças paradas', async () => {
  const db = openDb(':memory:');
  const staff = client(createApp(db));
  await staff('POST', '/setup', admin);
  const { id } = (await staff<{ id: number }>('POST', '/orders', order)).data;
  await staff('POST', '/parts', part);
  await staff('POST', '/parts', { ...part, name: 'Cabo antigo', quantity: 3 });
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'service', description: 'Troca de tela ', quantity: 1, unitCents: 10_000 }, { kind: 'part', description: 'Película', quantity: 1, unitCents: 3000, partId: 1 }] });
  for (const action of ['send', 'approve']) await staff('POST', `/orders/${id}/quote`, { action });
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  await sell(staff, { payments: [{ method: 'cash', amountCents: 6000 }], items: [film(2)] });
  const itemId = (await staff<SaleDetail>('GET', '/sales/1')).data.items[0]!.id;
  await staff('POST', '/sales/1/returns', { items: [{ itemId, quantity: 1, restock: false }], method: 'cash' });
  db.prepare('UPDATE stock_movements SET created_at = ? WHERE part_id = 2').run('2026-01-01T12:00:00.000Z');
  const { data } = await staff<ProfitReport>('GET', `/admin/profit?from=${today}&to=${today}`);
  assert.deepEqual(data.services, [{ name: 'Troca de tela', quantity: 1, billedCents: 10_000, costCents: 0 }]);
  assert.deepEqual(data.products, [{ name: 'Película', quantity: 2, billedCents: 6000, costCents: 1500 }], 'a com defeito não devolve o custo');
  assert.deepEqual(data.brands, [{ name: 'Acme', quantity: 1, billedCents: 13_000, costCents: 500 }]);
  assert.deepEqual(data.idle.map((p) => [p.name, p.lastOut]), [['Cabo antigo', null]]);
});

test('segunda cópia com senha: protege as antigas, só abre com a senha e segue protegendo em outro computador', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bancada-'));
  const pen = join(dir, 'pendrive');
  mkdirSync(pen);
  const open = (name: string) => {
    const path = join(dir, name, 'loja.db');
    const db = openDb(path);
    return { db, staff: client(createApp(db, createBackups(db, path, join(dir, name, 'backups')))) };
  };
  const first = open('um');
  await first.staff('POST', '/setup', admin);
  await first.staff('POST', '/orders', { ...order, customer: { name: 'Nome Bem Secreto', phone: '11955550100' } });
  const put = (staff: Staff, path: string, body: object) => staff<BackupStatus>('PUT', `/admin/backup/${path}`, body);
  assert.equal((await put(first.staff, 'password', { password: 'senha-do-pen' })).status, 409, 'falta escolher a pasta');
  await put(first.staff, 'copy', { dir: pen });
  writeFileSync(join(pen, 'loja-2026-01-01.db'), readFileSync(join(pen, `loja-${today}.db`)));
  assert.equal((await put(first.staff, 'password', { password: 'curta' })).status, 400);
  const locked = (await put(first.staff, 'password', { password: 'senha-do-pen' })).data.copy!;
  const file = `loja-${today}.bancada`;
  assert.deepEqual([readdirSync(pen).sort(), locked.protected, locked.locked], [['loja-2026-01-01.bancada', file], true, []]);
  assert.ok(!readFileSync(join(pen, file)).includes('Nome Bem Secreto'));
  assert.ok(readFileSync(join(pen, file)).length > 50_000, 'o conteúdo está lá');
  assert.ok(!JSON.stringify((await first.staff('GET', '/session')).data).includes('backup'), 'a chave não sai pela API');
  // Trocar a senha regrava as cópias, e neste computador a restauração não pede nada.
  await put(first.staff, 'password', { password: 'outra-senha' });
  assert.equal((await first.staff('POST', '/admin/backup/restore', { source: 'copy', name: file })).status, 200);

  const second = open('dois');
  await second.staff('POST', '/setup', { ...admin, email: 'provisoria@loja.com' });
  const status = (await put(second.staff, 'copy', { dir: pen })).data.copy!;
  assert.deepEqual([status.protected, status.locked.length], [false, 2], 'as duas do outro computador pedem senha');
  const foreign = status.files.find((f) => f.includes('ja-estava-aqui'))!;
  assert.ok(foreign.endsWith('.bancada') && readdirSync(pen).includes(`loja-${today}.db`), 'a de hoje do outro computador não foi substituída');
  const restore = (password: string) => second.staff<{ error?: string }>('POST', '/admin/backup/restore', { source: 'copy', name: foreign, password });
  assert.equal((await restore('')).status, 409);
  assert.equal((await restore('senha-do-pen')).status, 400);
  assert.equal(second.db.prepare('SELECT count(*) n FROM customers').get()!.n, 0, 'senha errada não altera nada');
  assert.equal((await restore('outra-senha')).status, 200);
  assert.equal(second.db.prepare('SELECT name FROM customers').get()!.name, 'Nome Bem Secreto');
  await second.staff('POST', '/login', admin);
  assert.equal((await second.staff<BackupStatus>('POST', '/admin/backup')).data.copy!.protected, true);
  // Desligar volta ao formato aberto; arquivo alterado é recusado.
  appendFileSync(join(pen, file), 'x');
  assert.equal((await second.staff('POST', '/admin/backup/restore', { source: 'copy', name: file })).status, 400);
  await second.staff('POST', '/admin/backup');
  assert.equal((await put(second.staff, 'password', { password: '' })).data.copy!.protected, false);
  assert.ok(readdirSync(pen).every((f) => f.endsWith('.db')), readdirSync(pen).join());
  first.db.close(); second.db.close();
});

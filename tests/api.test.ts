import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OrderDetail, OrderList, PublicOrder } from '../shared/domain.ts';
import { admin, client, items, order, setup } from './helpers.ts';

test('configuração inicial só funciona uma vez e a área interna exige login', async () => {
  const { guest } = await setup();
  assert.equal((await guest('POST', '/setup', { ...admin, email: 'x@x.com' })).status, 409);
  for (const path of ['/orders', '/orders/1', '/customers', '/admin/users']) assert.equal((await guest('GET', path)).status, 401);
});

test('login: senha errada, bloqueio por tentativas e logout', async () => {
  const { app, guest, staff } = await setup();
  assert.equal((await guest('POST', '/login', { email: admin.email, password: 'errada' })).status, 401);
  assert.equal((await guest('POST', '/login', { email: 'ANA@loja.com', password: admin.password })).status, 200);
  assert.equal((await guest('GET', '/orders')).status, 200);
  await staff('POST', '/logout');
  assert.equal((await staff('GET', '/orders')).status, 401);
  const attacker = client(app);
  for (let i = 0; i < 10; i++) await attacker('POST', '/login', { email: admin.email, password: 'errada' });
  assert.equal((await attacker('POST', '/login', { email: admin.email, password: admin.password })).status, 429);
});

test('fluxo completo: orçamento aprovado pelo link até a entrega', async () => {
  const { staff, guest, id, detail } = await setup();
  const { token } = await detail();
  assert.equal((await staff('POST', `/orders/${id}/quote`, { action: 'send' })).status, 400, 'sem itens');
  await staff('PUT', `/orders/${id}/items`, { items });
  assert.deepEqual((await guest<PublicOrder>('GET', `/public/${token}`)).data.items, [], 'rascunho não aparece');
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  assert.equal((await staff('PUT', `/orders/${id}/items`, { items: [] })).status, 409, 'itens travados');
  assert.equal((await staff('POST', `/orders/${id}/status`, { status: 'repairing' })).status, 409);

  const seen = (await guest<PublicOrder>('GET', `/public/${token}`)).data;
  assert.equal(seen.items.length, 1);
  const decision = { decision: 'approved', name: 'Bia', version: seen.quoteVersion };
  assert.equal((await guest('POST', `/public/${token}/decision`, decision)).status, 200);
  assert.equal((await guest('POST', `/public/${token}/decision`, { ...decision, decision: 'rejected' })).status, 409);
  assert.equal((await detail()).status, 'approved');
  for (const status of ['repairing', 'ready', 'delivered']) assert.equal((await staff('POST', `/orders/${id}/status`, { status })).status, 200);
  assert.ok((await detail()).deliveredAt);
  assert.equal((await staff('POST', `/orders/${id}/quote`, { action: 'reopen' })).status, 409);
});

test('cliente não consegue aprovar uma versão antiga do orçamento', async () => {
  const { staff, guest, id, detail } = await setup();
  await staff('PUT', `/orders/${id}/items`, { items });
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  const { token, quoteVersion } = await detail();
  await staff('POST', `/orders/${id}/quote`, { action: 'reopen' });
  await staff('PUT', `/orders/${id}/items`, { items: [{ ...items[0], unitCents: 99999 }] });
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  const decide = (version: number) => guest('POST', `/public/${token}/decision`, { decision: 'approved', name: 'Bia', version });
  assert.equal((await decide(quoteVersion)).status, 409);
  await staff('POST', `/orders/${id}/status`, { status: 'canceled' });
  assert.equal((await decide(quoteVersion + 1)).status, 409, 'ordem cancelada');
});

test('link público não expõe dados internos', async () => {
  const { staff, guest, id, detail } = await setup();
  await staff('POST', `/orders/${id}/notes`, { message: 'nota interna sigilosa', public: false });
  const { token } = await detail();
  const raw = JSON.stringify((await guest('GET', `/public/${token}`)).data);
  for (const secret of ['sigilosa', 'SN-SECRETO', 'Souza', '95555']) assert.ok(!raw.includes(secret), secret);
  assert.equal((await guest('GET', '/public/1')).status, 404);
});

test('busca por número, nome e telefone, com filtro e curingas literais', async () => {
  const { staff, id } = await setup();
  const search = async (query: string) => (await staff<OrderList>('GET', `/orders?${query}`)).data.orders.length;
  assert.equal(await search(`q=${id}`), 1);
  assert.equal(await search('q=souza'), 1);
  assert.equal(await search('q=11955550100'), 1);
  assert.equal(await search('q=%25'), 0);
  assert.equal(await search('status=ready'), 0);
});

test('técnico não administra e perde o acesso ao ser desativado', async () => {
  const { app, staff } = await setup();
  const teo = { name: 'Téo', email: 'teo@loja.com', role: 'technician', active: true };
  await staff('POST', '/admin/users', { ...teo, password: 'senha-forte' });
  const tech = client(app);
  await tech('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  assert.equal((await tech('GET', '/orders')).status, 200);
  assert.equal((await tech('GET', '/admin/users')).status, 403);
  assert.equal((await staff('PUT', '/admin/users/2', { ...teo, active: false })).status, 200);
  assert.equal((await tech('GET', '/orders')).status, 401);
  assert.equal((await staff('PUT', '/admin/users/1', { ...teo, email: admin.email })).status, 409);
});

test('validação devolve o campo com problema e exige JSON', async () => {
  const { app, staff } = await setup();
  const { status, data } = await staff<{ fields: Record<string, string> }>('POST', '/orders', { ...order, customer: { name: 'Bia', phone: '123' } });
  assert.equal(status, 400);
  assert.ok(data.fields['customer.phone']);
  assert.equal((await app.request('/api/logout', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })).status, 400);
});

test('administrador edita funcionário e redefine a senha, encerrando as sessões', async () => {
  const { app, staff } = await setup();
  const teo = { name: 'Téo', email: 'teo@loja.com', role: 'technician', active: true };
  await staff('POST', '/admin/users', { ...teo, password: 'senha-forte' });
  const tech = client(app);
  await tech('POST', '/login', { email: teo.email, password: 'senha-forte' });
  assert.equal((await tech('PUT', '/admin/users/2', { ...teo, role: 'admin' })).status, 403);
  assert.equal((await staff('PUT', '/admin/users/2', { ...teo, email: admin.email })).status, 409);
  assert.equal((await staff('PUT', '/admin/users/99', { ...teo, email: 'z@z.com' })).status, 404);
  assert.equal((await staff('PUT', '/admin/users/2/password', { password: 'outra-senha' })).status, 200);
  assert.equal((await tech('GET', '/orders')).status, 401);
  assert.equal((await tech('POST', '/login', { email: teo.email, password: 'outra-senha' })).status, 200);
});

test('fotos: envio, isolamento entre ordens, limite e exclusão registrada', async () => {
  const { app, staff, guest, id, detail } = await setup();
  const login = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(admin) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const send = async (stage: string, data = jpeg, type = 'image/jpeg', auth = cookie) =>
    (await app.request(`/api/orders/${id}/photos/${stage}`, { method: 'POST', headers: { 'content-type': type, cookie: auth }, body: data })).status;
  assert.equal(await send('in', jpeg, 'image/jpeg', ''), 401);
  assert.equal(await send('in', new TextEncoder().encode('<svg onload=x>')), 400);
  assert.equal(await send('in', jpeg, 'text/plain'), 400);
  assert.equal(await send('in', new Uint8Array(6 * 1024 * 1024)), 400);
  assert.equal(await send('in'), 201);
  assert.equal(await send('out'), 201);

  const { token, photos } = await detail();
  assert.deepEqual(photos.map((p) => p.stage), ['in', 'out']);
  const image = await app.request(`/api/public/${token}/photos/${photos[0]!.id}`);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), jpeg);
  assert.equal((await guest('GET', `/orders/${id}/photos/${photos[0]!.id}`)).status, 401);
  const other = (await staff<{ id: number }>('POST', '/orders', order)).data.id;
  const otherToken = (await staff<OrderDetail>('GET', `/orders/${other}`)).data.token;
  assert.equal((await guest('GET', `/public/${otherToken}/photos/${photos[0]!.id}`)).status, 404);
  assert.equal((await staff('DELETE', `/orders/${other}/photos/${photos[0]!.id}`)).status, 404);

  for (let i = 1; i < 10; i++) assert.equal(await send('in'), 201);
  assert.equal(await send('in'), 409);
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal(await send('out'), 201);
  const { data } = await staff<OrderDetail>('DELETE', `/orders/${id}/photos/${photos[0]!.id}`);
  assert.equal(data.photos.length, 11);
  assert.deepEqual([data.events[0]!.message, data.events[0]!.public], ['Foto da entrada excluída', false]);
});

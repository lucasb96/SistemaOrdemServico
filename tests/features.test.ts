import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { localDay } from '../server/http.ts';
import { createNetwork, lanAddress } from '../server/network.ts';
import type { NetworkStatus, OrderDetail, PublicOrder, Report, Shop } from '../shared/domain.ts';
import { crc16, normalizePixKey, pixKeyType, pixPayload } from '../shared/pix.ts';
import { client, items, order, setup } from './helpers.ts';

const shop = { name: 'Loja', phone: '', address: '', warrantyDays: 90, terms: '', publicUrl: '', diagnosticFeeCents: 5000, pixKeyType: 'cpf', pixKey: '529.982.247-25', pixCity: 'São Paulo' };
type Ctx = Awaited<ReturnType<typeof setup>>;
const quote = (t: Ctx, action: string) => t.staff('POST', `/orders/${t.id}/quote`, { action });
const seen = async (t: Ctx) => (await t.guest<PublicOrder>('GET', `/public/${(await t.detail()).token}`)).data;

test('Pix: CRC do exemplo do Banco Central e código montado campo a campo', () => {
  const example = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304';
  assert.equal(crc16(example), '1D3D');
  const code = pixPayload({ key: 'loja@exemplo.com', name: 'Eletrônica & Cia do João Assistência', city: 'São José dos Campos', cents: 123456, reference: 'OS0012' });
  const fields: Record<string, string> = {};
  for (let i = 0; i < code.length;) { const size = Number(code.slice(i + 2, i + 4)); fields[code.slice(i, i + 2)] = code.slice(i + 4, i + 4 + size); i += 4 + size; }
  assert.deepEqual(fields, {
    '00': '01', 26: '0014br.gov.bcb.pix0116loja@exemplo.com', 52: '0000', 53: '986', 54: '1234.56', 58: 'BR',
    59: 'Eletronica Cia do Joao As', 60: 'Sao Jose dos Ca', 62: '0506OS0012', 63: crc16(code.slice(0, -4)),
  });
});

test('Pix: chaves são normalizadas e as inválidas, recusadas', () => {
  const valid = [
    ['cpf', '529.982.247-25', '52998224725'], ['cnpj', '11.222.333/0001-81', '11222333000181'], ['cnpj', '12.abc.345/01DE-35', '12ABC34501DE35'],
    ['phone', '(11) 95555-0100', '+5511955550100'], ['phone', '+55 11 95555-0100', '+5511955550100'], ['phone', '(55) 95555-0100', '+5555955550100'],
    ['email', ' Loja@Exemplo.com ', 'loja@exemplo.com'], ['random', '123E4567-e12b-12d1-a456-426655440000', '123e4567-e12b-12d1-a456-426655440000'],
  ] as const;
  for (const [type, input, expected] of valid) { assert.equal(normalizePixKey(type, input), expected); assert.equal(pixKeyType(expected), type); }
  for (const [type, input] of [['cpf', '529.982.247-26'], ['cpf', '111.111.111-11'], ['cnpj', '11.222.333/0001-82'], ['phone', '3333-4444'], ['email', 'loja'], ['random', '123']] as const)
    assert.equal(normalizePixKey(type, input), null, input);
});

test('ajustes validam a chave Pix e visitantes não a recebem', async () => {
  const t = await setup();
  const bad = await t.staff<{ fields: Record<string, string> }>('PUT', '/admin/shop', { ...shop, pixKey: '123', pixCity: '' });
  assert.deepEqual([bad.status, Object.keys(bad.data.fields).sort()], [400, ['pixCity', 'pixKey']]);
  assert.equal((await t.staff<Shop>('PUT', '/admin/shop', shop)).data.pixKey, '52998224725');
  const visitor = (await t.guest<{ shop: Shop }>('GET', '/session')).data.shop;
  assert.deepEqual([visitor.name, visitor.pixKey], ['', '']);
});

test('link do cliente mostra o Pix do saldo só depois da resposta', async () => {
  const t = await setup();
  await t.staff('PUT', `/orders/${t.id}/items`, { items }); // 21,00
  await quote(t, 'send');
  assert.equal((await seen(t)).pix, null, 'sem chave');
  await t.staff('PUT', '/admin/shop', shop);
  assert.equal((await seen(t)).pix, null, 'aguardando resposta');
  await quote(t, 'approve');
  assert.match((await seen(t)).pix!, /540521\.00/);
  await t.staff('POST', `/orders/${t.id}/payments`, { kind: 'payment', method: 'pix', amountCents: 1000 });
  assert.match((await seen(t)).pix!, /540511\.00/);
  await t.staff('POST', `/orders/${t.id}/payments`, { kind: 'payment', method: 'pix', amountCents: 1100 });
  assert.equal((await seen(t)).pix, null, 'quitada');
});

test('taxa de diagnóstico: vale a da abertura e só é cobrada na recusa', async () => {
  const t = await setup();
  await t.staff('PUT', '/admin/shop', shop);
  assert.equal((await t.detail()).diagnosticFeeCents, 0, 'ordem antiga não muda');
  const id = (await t.staff<{ id: number }>('POST', '/orders', order)).data.id;
  const n: Ctx = { ...t, id, detail: async () => (await t.staff<OrderDetail>('GET', `/orders/${id}`)).data };
  const fee = async (diagnosticFeeCents: number) => (await t.staff('PUT', `/orders/${id}/fee`, { diagnosticFeeCents })).status;
  const pay = async (amountCents: number) => (await t.staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'cash', amountCents })).status;
  assert.equal(await pay(100), 409, 'taxa não é devida antes da recusa');
  await t.staff('PUT', `/orders/${id}/items`, { items });
  await quote(n, 'send');
  assert.deepEqual([(await seen(n)).dueCents, (await seen(n)).diagnosticFeeCents], [2100, 5000]);
  assert.equal(await fee(6000), 409, 'não aumenta depois que o cliente viu');
  assert.equal(await fee(4000), 200);
  await quote(n, 'reject');
  assert.equal((await seen(n)).dueCents, 4000);
  assert.match((await seen(n)).pix!, /540540\.00/);
  assert.equal(await pay(4001), 409);
  assert.equal(await pay(4000), 201);
  await t.staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal(await fee(0), 409, 'encerrada');
  const report = (await t.staff<Report>('GET', `/admin/reports?from=${localDay()}&to=${localDay()}`)).data;
  assert.deepEqual([report.feesCents, report.billedCents, report.delivered], [4000, 0, 0]);
  await t.staff('POST', `/orders/${t.id}/status`, { status: 'canceled' });
  assert.equal((await seen(t)).dueCents, 0);
});

test('verificação da entrada: aparece para o cliente e mudanças ficam no histórico dele', async () => {
  const t = await setup();
  const list = { screen: 'fail', camera: 'ok', sound: 'ok', buttons: 'ok', charging: 'untested' };
  const id = (await t.staff<{ id: number }>('POST', '/orders', { ...order, checklist: list })).data.id;
  const get = async () => (await t.staff<OrderDetail>('GET', `/orders/${id}`)).data;
  assert.deepEqual((await get()).checklist, list);
  const put = (body: unknown) => t.staff('PUT', `/orders/${id}/checklist`, body);
  assert.equal((await put({ screen: 'ok' })).status, 400);
  await put(list);
  assert.equal((await get()).events.length, 1, 'salvar igual não registra nada');
  await put({ ...list, screen: 'ok' });
  const view = (await t.guest<PublicOrder>('GET', `/public/${(await get()).token}`)).data;
  assert.equal(view.checklist!.screen, 'ok');
  assert.equal(view.events[0]!.message, 'Verificação da entrada alterada. Tela e toque: de com defeito para funciona');
  await t.staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal((await put(list)).status, 409);
  assert.equal((await t.detail()).checklist, null);
});

test('acesso pela rede liga e desliga sem reiniciar e fica salvo', async () => {
  const db = openDb(':memory:');
  const port = 41873;
  const network = createNetwork(db, port);
  const app = createApp(db, undefined, network);
  const staff = client(app);
  await network.start(app.fetch);
  try {
    const reach = (host: string) => fetch(`http://${host}:${port}/api/session`, { headers: { connection: 'close' }, signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
    await staff('POST', '/setup', { name: 'Ana', email: 'ana@loja.com', password: 'senha-forte', shopName: 'Loja' });
    const lan = await lanAddress();
    assert.equal(await reach('127.0.0.1'), true);
    if (lan) assert.equal(await reach(lan), false, 'desligado por padrão');
    const on = await staff<NetworkStatus>('PUT', '/admin/network', { enabled: true });
    assert.deepEqual(on.data, { enabled: true, url: lan && `http://${lan}:${port}`, fixed: false });
    assert.equal(await reach('127.0.0.1'), true);
    if (lan) assert.equal(await reach(lan), true);
    await staff('PUT', '/admin/network', { enabled: false });
    if (lan) assert.equal(await reach(lan), false);
    assert.equal(await reach('127.0.0.1'), true);
    assert.equal((await client(app)('PUT', '/admin/network', { enabled: true })).status, 401);
  } finally { network.close(); }
});

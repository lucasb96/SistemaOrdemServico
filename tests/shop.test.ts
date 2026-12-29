import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { localDay } from '../server/http.ts';
import type { Dashboard, OpenBalance, OrderDetail, Part, Report, Session, Shop, User } from '../shared/domain.ts';
import { DEFAULT_MESSAGES, fillMessage } from '../shared/messages.ts';
import { orderMessage } from '../src/lib.ts';
import { admin, client, order, setup } from './helpers.ts';

const today = localDay();
const labor = { kind: 'service', description: 'Mão de obra', quantity: 1, unitCents: 10_000 };
type Staff = Awaited<ReturnType<typeof setup>>['staff'];
const status = (staff: Staff, id: number, to: string, part?: object) => staff<OrderDetail & { error?: string }>('POST', `/orders/${id}/status`, { status: to, ...(part ? { part } : {}) });
const approve = async (staff: Staff, id: number, items: object[]) => {
  await staff('PUT', `/orders/${id}/items`, { items });
  for (const action of ['send', 'approve']) await staff('POST', `/orders/${id}/quote`, { action });
};

test('código de recuperação troca a senha uma vez e encerra as outras sessões', async () => {
  const { app, staff, guest } = await setup();
  const session = async (c: Staff) => (await c<Session>('GET', '/session')).data;
  assert.equal((await session(staff)).needsRecovery, true);
  assert.equal((await staff('POST', '/admin/recovery-code', { current: 'errada' })).status, 400);
  const old = (await staff<{ code: string }>('POST', '/admin/recovery-code', { current: admin.password })).data.code;
  const { code } = (await staff<{ code: string }>('POST', '/admin/recovery-code', { current: admin.password })).data;
  assert.match(code, /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/);
  assert.equal((await session(staff)).needsRecovery, false);
  const recover = (c: Staff, values: object) => c('POST', '/recover', { email: admin.email, password: 'outra-senha', ...values });
  assert.equal((await recover(guest, { code: old })).status, 400, 'gerar outro invalida o anterior');
  assert.equal((await recover(guest, { code: '-' })).status, 400, 'código vazio não vale');
  assert.equal((await recover(guest, { code, password: 'curta' })).status, 400);
  assert.equal((await recover(guest, { code: code.toLowerCase().replaceAll('-', ' ') })).status, 200);
  assert.equal((await session(guest)).user!.email, admin.email);
  assert.equal((await session(guest)).needsRecovery, true);
  assert.equal((await session(staff)).user, null);
  const other = client(app);
  assert.equal((await recover(other, { code })).status, 400, 'vale uma vez só');
  assert.equal((await other('POST', '/login', { email: admin.email, password: admin.password })).status, 401);
  assert.equal((await other('POST', '/login', { email: admin.email, password: 'outra-senha' })).status, 200);
});

test('recuperação é limitada e não serve a técnicos', async () => {
  const { app, staff, guest } = await setup();
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician' });
  const tech = client(app);
  await tech('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  assert.equal((await tech('POST', '/admin/recovery-code', { current: 'senha-forte' })).status, 403);
  // Quem nunca gerou código tem o campo vazio no banco, e isso não pode ser aceito.
  assert.equal((await guest('POST', '/recover', { email: 'teo@loja.com', code: ' - ', password: 'outra-senha' })).status, 400);
  for (let i = 0; i < 10; i++) await guest('POST', '/recover', { email: admin.email, code: 'AAAA', password: 'outra-senha' });
  assert.equal((await guest('POST', '/recover', { email: admin.email, code: 'AAAA', password: 'outra-senha' })).status, 429);
});

test('aguardando peça mostra o motivo à equipe, esconde do cliente e sai dos atrasos', async () => {
  const { staff, guest, id, detail } = await setup();
  await staff('POST', '/parts', { name: 'Tela', quantity: 3, minQuantity: 0, costCents: 100, priceCents: 200 });
  const stock = async () => (await staff<Part[]>('GET', '/parts')).data[0]!.quantity;
  const { customer: _c, ...device } = order;
  await staff('PUT', `/orders/${id}`, { ...device, dueDate: '2020-01-01' });
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'part', description: 'Tela', quantity: 1, unitCents: 200, partId: 1 }] });
  const wait = { description: 'Tela original', supplier: 'Fornecedor Secreto', eta: '2020-01-05' };
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  assert.equal((await status(staff, id, 'waiting_part', wait)).status, 409);
  await staff('POST', `/orders/${id}/quote`, { action: 'reject' });
  assert.equal((await status(staff, id, 'waiting_part', wait)).status, 409);
  await staff('POST', `/orders/${id}/quote`, { action: 'reopen' });
  assert.deepEqual((await status(staff, id, 'waiting_part', wait)).data.partWait, wait);
  assert.equal(await stock(), 3);
  const { data: board } = await staff<Dashboard>('GET', '/dashboard');
  assert.equal(board.late.length, 0);
  assert.deepEqual([board.parts[0]!.partDescription, board.parts[0]!.partSupplier, board.parts[0]!.since], ['Tela original', 'Fornecedor Secreto', '2020-01-05']);
  const seen = JSON.stringify((await guest('GET', `/public/${(await detail()).token}`)).data);
  assert.ok(seen.includes('Aguardando peça') && !seen.includes('Secreto') && !seen.includes('Tela original'));

  const events = async () => (await detail()).events.length;
  const before = await events();
  await status(staff, id, 'waiting_part', wait);
  assert.equal(await events(), before, 'salvar sem mudar nada não enche o histórico');
  await status(staff, id, 'waiting_part', { ...wait, eta: null });
  assert.equal((await detail()).partWait!.eta, null);
  assert.equal(await events(), before + 1);

  await status(staff, id, 'repairing');
  assert.equal(await stock(), 2);
  assert.equal((await detail()).partWait, null);
  await status(staff, id, 'waiting_part');
  assert.equal(await stock(), 2, 'a peça já usada continua no aparelho');
  assert.equal((await detail()).partWait!.description, '', 'nova espera começa sem os dados da anterior');
  await status(staff, id, 'canceled');
  assert.equal(await stock(), 3);
});

test('a receber lista quem deve e quem tem valor a devolver', async () => {
  const { staff, id } = await setup();
  const open = async () => (await staff<OpenBalance[]>('GET', '/balances')).data.map((o) => [o.id, o.balanceCents]);
  const create = async () => (await staff<{ id: number }>('POST', '/orders', { ...order, diagnosticFeeCents: 3000 })).data.id;
  const pay = (orderId: number, amountCents: number, kind = 'payment') => staff('POST', `/orders/${orderId}/payments`, { kind, method: 'cash', amountCents });
  await approve(staff, id, [labor]);
  await pay(id, 4000);
  assert.deepEqual(await open(), [], 'só entra depois de entregue');
  await status(staff, id, 'delivered');
  assert.deepEqual(await open(), [[id, 6000]]);
  const refused = await create();
  await staff('PUT', `/orders/${refused}/items`, { items: [labor] });
  for (const action of ['send', 'reject']) await staff('POST', `/orders/${refused}/quote`, { action });
  await status(staff, refused, 'delivered');
  const canceled = await create();
  await approve(staff, canceled, [labor]);
  await pay(canceled, 2500);
  await status(staff, canceled, 'canceled');
  assert.deepEqual((await open()).sort(), [[id, 6000], [refused, 3000], [canceled, -2500]]);
  assert.deepEqual((await staff<Dashboard>('GET', '/dashboard')).data.debts, { count: 2, cents: 9000 });
  await pay(id, 6000);
  await pay(canceled, 2500, 'refund');
  assert.deepEqual(await open(), [[refused, 3000]]);
});

test('comissão é gravada na entrega e segue a base escolhida', async () => {
  const { staff, id } = await setup();
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician', commissionBps: 1250 });
  const team = async () => (await staff<User[]>('GET', '/admin/users')).data;
  const teo = (await team()).find((u) => u.name === 'Téo')!;
  const edit = (patch: object) => staff('PUT', `/admin/users/${teo.id}`, { name: teo.name, email: teo.email, role: teo.role, active: true, ...patch });
  const total = async () => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data.technicians.map((t) => t.commissionCents);
  await approve(staff, id, [labor, { kind: 'part', description: 'Tela', quantity: 2, unitCents: 5000 }]);
  await staff('PUT', `/orders/${id}/technician`, { technicianId: teo.id });
  await status(staff, id, 'delivered');
  assert.deepEqual(await total(), [2500]);
  await edit({ commissionBps: 5000 });
  assert.deepEqual(await total(), [2500], 'mudar o percentual não altera o que já foi entregue');
  await edit({});
  assert.equal((await team()).find((u) => u.id === teo.id)!.commissionBps, 5000, 'editar sem o campo mantém o percentual');
  assert.equal((await edit({ commissionBps: 10_001 })).status, 400);
  const { data } = await staff<Session>('GET', '/session');
  const shop = { ...data.shop, pixKeyType: 'cnpj', phone: '', address: '', terms: '' };
  assert.equal((await staff<Shop>('PUT', '/admin/shop', { ...shop, commissionBase: 'services' })).data.commissionBase, 'services');
  await status(staff, id, 'ready');
  assert.deepEqual(await total(), []);
  await status(staff, id, 'delivered');
  assert.deepEqual(await total(), [5000], '50% só da mão de obra');
  await staff('PUT', `/orders/${id}/technician`, { technicianId: null });
  assert.deepEqual(await total(), [0]);
});

test('código repetido é recusado e a entrada em lote é tudo ou nada', async () => {
  const { staff } = await setup();
  const part = (name: string, sku: string, active = true) => ({ name, sku, minQuantity: 0, costCents: 0, priceCents: 0, active });
  await staff('POST', '/parts', { ...part('Cabo', '789A'), quantity: 1 });
  assert.equal((await staff('POST', '/parts', { ...part('Outro', '789a'), quantity: 0 })).status, 409);
  for (const name of ['Capa', 'Fone']) assert.equal((await staff('POST', '/parts', { ...part(name, ''), quantity: 0 })).status, 201, 'sem código não conta como repetido');
  assert.equal((await staff('PUT', '/parts/2', part('Capa', '789A'))).status, 409);
  assert.equal((await staff('PUT', '/parts/1', part('Cabo USB', '789A'))).status, 200);
  await staff('PUT', '/parts/1', part('Cabo USB', '789A', false));
  assert.equal((await staff('PUT', '/parts/2', part('Capa', '789A'))).status, 200);
  assert.equal((await staff('PUT', '/parts/1', part('Cabo USB', '789A'))).status, 409, 'voltar a usar também confere');
  const quantities = async () => Object.fromEntries((await staff<Part[]>('GET', '/parts')).data.map((p) => [p.id, p.quantity]));
  const enter = (...items: [number, number][]) => staff('POST', '/parts/entries', { reason: 'Compra', items: items.map(([partId, quantity]) => ({ partId, quantity })) });
  assert.equal((await enter([2, 5], [99, 1])).status, 404);
  assert.deepEqual(await quantities(), { 1: 1, 2: 0, 3: 0 });
  assert.equal((await enter([2, 5], [3, 2])).status, 201);
  assert.deepEqual(await quantities(), { 1: 1, 2: 5, 3: 2 });
});

test('mensagens da loja substituem as originais e recusam palavras desconhecidas', async () => {
  const { staff } = await setup();
  const save = (messages: object, reviewUrl = '') => staff<Shop & { fields?: Record<string, string> }>('PUT', '/admin/messages', { messages: { ...DEFAULT_MESSAGES, ...messages }, reviewUrl });
  assert.match((await save({ ready: 'Oi {clinte}' })).data.fields!['messages.ready']!, /\{clinte\}/);
  assert.equal((await save({ ready: 'Deve {valor}' })).status, 400, 'valor só existe na cobrança');
  assert.equal((await save({}, 'javascript:alert(1)')).status, 400);
  const { data: shop } = await save({ ready: '{cliente}, pode buscar o {aparelho}!', update: '' }, 'https://g.page/r/loja/review');
  assert.equal(shop.messages.update, DEFAULT_MESSAGES.update, 'vazio volta ao original');
  const o = { id: 7, token: 'abc', status: 'ready' as const, customerName: '{valor} Souza', deviceType: 'Celular', brand: 'Acme', model: 'X' };
  const published = { ...shop, publicUrl: 'https://loja.com' };
  assert.equal(orderMessage(published, o), '{valor}, pode buscar o Acme X! Detalhes: https://loja.com/acompanhar/abc');
  assert.equal(orderMessage({ ...shop, publicUrl: 'http://192.168.0.5:4180' }, o), '{valor}, pode buscar o Acme X!');
  assert.match(orderMessage(published, { ...o, status: 'waiting_part' } as never), /chegada de uma peça.+Acompanhe por aqui/);
  assert.match(orderMessage(published, o, 'debt', 6000).replace(/\s/g, ' '), /valor de R\$ 60,00/);
  assert.match(orderMessage(published, o, 'review'), /atendimento\. https:\/\/g\.page\/r\/loja\/review$/);
  assert.equal(fillMessage('{toString}', {}), '{toString}');
});

/** Lê os arquivos de dentro do zip pelo índice no fim, como o Excel faz. */
function unzip(file: Buffer) {
  const end = file.lastIndexOf(Buffer.from('PK\x05\x06'));
  const files: Record<string, string> = {};
  for (let at = file.readUInt32LE(end + 16), n = file.readUInt16LE(end + 10); n > 0; n--) {
    const [packed, , nameLength] = [file.readUInt32LE(at + 20), file.readUInt32LE(at + 24), file.readUInt16LE(at + 28)];
    const start = file.readUInt32LE(at + 42);
    const name = file.toString('utf8', at + 46, at + 46 + nameLength);
    files[name] = inflateRawSync(file.subarray(start + 30 + nameLength, start + 30 + nameLength + packed)).toString();
    at += 46 + nameLength;
  }
  return files;
}
test('planilha traz o caixa do período sem os estornos e é só do administrador', async () => {
  const { app, staff, id } = await setup();
  await approve(staff, id, [labor]);
  const pay = (amountCents: number) => staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'pix', amountCents });
  await pay(1111); await pay(2222);
  await staff('POST', `/orders/${id}/payments/1/void`);
  await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 3000 }], items: [{ description: '=1+1 <Capa> & "cia"', quantity: 2, unitCents: 1500 }] });
  await staff('POST', `/admin/cash/${today}/expenses`, { kind: 'bills', description: 'Luz', method: 'cash', amountCents: 700 });
  await status(staff, id, 'delivered');
  const { headers } = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: admin.email, password: admin.password }) });
  const get = (query: string, cookie = headers.get('set-cookie')!.split(';')[0]!) => app.request(`/api/admin/export?${query}`, { headers: { cookie } });
  const res = await get(`from=${today}&to=${today}`);
  assert.equal(res.headers.get('content-disposition'), `attachment; filename="bancada-${today}.xlsx"`);
  const files = unzip(Buffer.from(await res.arrayBuffer()));
  const [summary, cash, sales, orders] = [1, 2, 3, 4].map((n) => files[`xl/worksheets/sheet${n}.xml`]!) as [string, string, string, string];
  assert.ok(cash.includes('<v>22.22</v>') && cash.includes('<v>30</v>') && cash.includes('<v>7</v>') && !cash.includes('11.11'));
  assert.ok(sales.includes('t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;Capa&gt; &amp; &quot;cia&quot;</t>'));
  assert.ok(summary.includes('<v>123</v>'), 'lucro: 100 da ordem + 30 da venda - 7 da luz');
  assert.ok(orders.includes('Bia Souza'));
  assert.equal((await get('from=2024-02-02&to=2024-01-01')).status, 400);
  assert.equal((await get(`from=${today}&to=${today}`, '')).status, 401);
});

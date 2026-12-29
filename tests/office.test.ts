import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { nextMonth } from '../server/bills.ts';
import { migrate, openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import type { AuditList, BillList, CashDay, Customer, Dashboard, DeviceVisit, ForgottenOrder, OrderDetail, Part, Report, Sale, Session, Shop } from '../shared/domain.ts';
import { phoneKey } from '../shared/domain.ts';
import { isBarcode, readInvoice } from '../shared/nfe.ts';
import { contrast, PRESET_COLORS, themeColors } from '../shared/theme.ts';
import { admin, client, order, setup } from './helpers.ts';

const today = localDay();
type Staff = Awaited<ReturnType<typeof setup>>['staff'];
const shopBody = async (staff: Staff) => ({ ...(await staff<Session>('GET', '/session')).data.shop, pixKeyType: 'cnpj' });
const report = async (staff: Staff) => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
const history = async (staff: Staff, area = '') => (await staff<AuditList>('GET', `/admin/audit?area=${area}`)).data.entries.map((e) => e.message.replace(/\s/g, ' '));
const technician = async (app: ReturnType<typeof createApp>, staff: Staff) => {
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician' });
  const tech = client(app);
  await tech('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  return tech;
};

test('taxa da maquininha fica gravada em cada recebimento e sai do lucro', async () => {
  const { staff, id } = await setup();
  const fees = async (debitFeeBps: number, creditFeeBps: number) => staff<Shop>('PUT', '/admin/shop', { ...(await shopBody(staff)), debitFeeBps, creditFeeBps });
  assert.equal((await fees(150, 400)).data.creditFeeBps, 400);
  const sell = (payments: object[]) => staff<{ error?: string }>('POST', '/sales', { payments, items: [{ description: 'Capa', quantity: 1, unitCents: 10_000 }] });
  await sell([{ method: 'credit', amountCents: 6000 }, { method: 'cash', amountCents: 4000 }]);
  await fees(150, 900);
  assert.equal((await report(staff)).cardFeesCents, 240, 'mudar a taxa não altera o que já entrou');
  await staff('PUT', `/orders/${id}/items`, { items: [{ kind: 'service', description: 'Mão de obra', quantity: 1, unitCents: 10_000 }] });
  const pay = (kind: string) => staff('POST', `/orders/${id}/payments`, { kind, method: 'debit', amountCents: 10_000 });
  await pay('payment');
  assert.equal((await report(staff)).cardFeesCents, 390);
  await pay('refund');
  assert.equal((await report(staff)).cardFeesCents, 240, 'a devolução desfaz a taxa');
  const bad = await sell([{ method: 'pix', amountCents: 9999 }]);
  assert.equal(bad.status, 400);
  assert.match(bad.data.error!, /somam/);
  const { data: [sale] } = await staff<Sale[]>('GET', `/sales/${today}`);
  assert.deepEqual(sale!.payments, [{ method: 'credit', installments: 1, amountCents: 6000 }, { method: 'cash', installments: 1, amountCents: 4000 }]);
  const closed = await staff<CashDay>('POST', `/admin/cash/${today}/closing`, { openingCents: 0, countedCents: 4000 });
  assert.equal(closed.data.closing!.expectedCents, 4000, 'só a parte em dinheiro vai para a gaveta');
});

test('vendas antigas mantêm a forma de pagamento depois da atualização', () => {
  const db = openDb(':memory:', 6);
  db.exec(`INSERT INTO users (id, name, email, password_hash, role) VALUES (1, 'Ana', 'a@a.com', 'x', 'admin');
    INSERT INTO sales (id, user_id, method, note, day, created_at) VALUES (1, 1, 'pix', '', '2026-01-02', '2026-01-02T10:00:00Z');
    INSERT INTO sale_items (sale_id, description, quantity, unit_cents, cost_cents) VALUES (1, 'Capa', 2, 1500, 0), (1, 'Cabo', 1, 500, 0);`);
  migrate(db);
  assert.deepEqual({ ...(db as DatabaseSync).prepare('SELECT method, amount_cents amount, fee_cents fee FROM sale_payments').get() }, { method: 'pix', amount: 3500, fee: 0 });
});

test('telefone repetido pede confirmação e cadastros podem ser juntados', async () => {
  assert.equal(phoneKey('+55 (11) 95555-0100'), phoneKey('11 5555-0100'));
  assert.notEqual(phoneKey('(11) 95555-0100'), phoneKey('(21) 95555-0100'));
  const { app, staff, id } = await setup();
  const bia = { name: 'Beatriz Souza', phone: '+55 11 95555 0100', document: '123', notes: 'Prefere manhã' };
  const blocked = await staff<{ error: string }>('POST', '/customers', bia);
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error, /Bia Souza/);
  assert.equal((await staff('POST', '/orders', { ...order, customer: bia, samePhone: false })).status, 409);
  const { data: second } = await staff<{ id: number }>('POST', '/orders', { ...order, customer: bia });
  assert.deepEqual((await staff<Customer[][]>('GET', '/customers/duplicates')).data.map((g) => g.map((c) => c.id)), [[1, 2]]);
  assert.equal((await staff<Customer[]>('GET', '/customers/by-phone?phone=1155550100')).data.length, 2);
  const tech = await technician(app, staff);
  assert.equal((await tech('POST', '/admin/customers/merge', { keep: 1, remove: 2 })).status, 403);
  assert.equal((await staff('POST', '/admin/customers/merge', { keep: 1, remove: 1 })).status, 400);
  assert.equal((await staff('POST', '/admin/customers/merge', { keep: 1, remove: 2 })).status, 200);
  const { customer, orders } = (await staff<{ customer: Customer; orders: { id: number }[] }>('GET', '/customers/1')).data;
  assert.deepEqual([customer.name, customer.document, customer.notes, orders.map((o) => o.id)], ['Bia Souza', '123', 'Prefere manhã', [second.id, id]]);
  assert.deepEqual((await staff('GET', '/customers/duplicates')).data, []);
  assert.match((await history(staff, 'customers'))[0]!, /Beatriz Souza .+ juntado ao de Bia Souza/);
});

const line = (n: number, prod: string, extra = '') => `<det nItem="${n}"><prod>${prod}</prod><imposto><ICMS><ICMS10><vICMSST>${extra || '0.00'}</vICMSST></ICMS10></ICMS></imposto></det>`;
const KEY = '35261211111111111111550010000012341000012345';
const XML = `<?xml version="1.0" encoding="UTF-8"?><!-- nota --><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe versao="4.00" Id="NFe${KEY}">
<ide><nNF>1234</nNF><dhEmi>2026-12-01T10:00:00-03:00</dhEmi></ide><emit><xNome>PECAS &amp; CIA LTDA</xNome></emit>
${line(1, '<cProd>A1</cProd><cEAN>SEM GTIN</cEAN><xProd>TELA LCD IPHONE 13</xProd><uCom>UN</uCom><qCom>2.0000</qCom><vProd>500.00</vProd><cEANTrib>SEM GTIN</cEANTrib><vFrete>10.00</vFrete>', '30.00')}
${line(2, '<cProd>B2</cProd><cEAN>17891000100106</cEAN><xProd><![CDATA[CABO USB]]></xProd><uCom>CX</uCom><qCom>1.0000</qCom><vProd>100.00</vProd><cEANTrib>7891000100103</cEANTrib><uTrib>UN</uTrib><qTrib>10.0000</qTrib><vDesc>20.00</vDesc>')}
<total><ICMSTot><vNF>620.00</vNF></ICMSTot></total><cobr><fat><nFat>1</nFat></fat><dup><nDup>001</nDup><dVenc>2026-12-31</dVenc><vDup>310.00</vDup></dup><dup><nDup>002</nDup><dVenc>2027-01-31</dVenc><vDup>310.00</vDup></dup></cobr>
</infNFe></NFe></nfeProc>`;
test('nota do fornecedor é lida com custo real, unidade certa e parcelas', () => {
  assert.ok(isBarcode('7891000100103') && !isBarcode('7891000100104') && !isBarcode('SEM GTIN') && !isBarcode('00000000'));
  const note = readInvoice(XML);
  assert.deepEqual([note.key, note.number, note.supplier, note.issued, note.totalCents], [KEY, '1234', 'PECAS & CIA LTDA', '2026-12-01', 62_000]);
  assert.deepEqual(note.items.map((i) => [i.name, i.code, i.unit, i.quantity, i.costCents]), [['Tela Lcd IPHONE 13'.replace('IPHONE', 'Iphone'), '', 'UN', 2, 27_000], ['Cabo Usb', '7891000100103', 'UN', 10, 800]]);
  assert.deepEqual(note.installments, [{ due: '2026-12-31', amountCents: 31_000 }, { due: '2027-01-31', amountCents: 31_000 }]);
  assert.throws(() => readInvoice('<nota><a></nota>'), /não é um XML válido/);
  assert.throws(() => readInvoice('oi'), /não é o XML de uma nota/);
  assert.throws(() => readInvoice('<html><body>oi</body></html>'), /não é o XML de uma nota/);
});

test('importar a nota dá entrada, cadastra o que falta e só vale uma vez', async () => {
  const { app, staff } = await setup();
  await staff('POST', '/parts', { name: 'Cabo', sku: '7891000100103', quantity: 1, minQuantity: 0, costCents: 500, priceCents: 2500 });
  const items = [{ partId: 1, name: 'Cabo', sku: '', quantity: 10, costCents: 800, priceCents: 0 }, { partId: null, name: 'Tela', sku: 'T1', quantity: 2, costCents: 27_000, priceCents: 40_000 }];
  const send = (c: Staff, patch: object = {}) => c('POST', '/parts/invoice', { key: KEY, number: '1234', supplier: 'Peças', updateCosts: true, items, ...patch });
  assert.equal((await send(staff, { items: [...items, { ...items[1], name: 'Outra' }] })).status, 409, 'código repetido desfaz tudo');
  assert.equal((await send(staff, { items: [{ ...items[0], quantity: 1.5 }] })).status, 400);
  const tech = await technician(app, staff);
  const bills = [{ due: '2026-12-31', amountCents: 31_000 }, { due: '2027-01-31', amountCents: 31_000 }];
  assert.equal((await send(tech, { bills })).status, 403);
  assert.equal((await staff('GET', `/invoices/${KEY}`)).data, null);
  assert.equal((await send(staff, { bills })).status, 201);
  assert.equal((await send(staff)).status, 409);
  const parts = (await staff<Part[]>('GET', '/parts')).data;
  assert.deepEqual(parts.map((p) => [p.name, p.quantity, p.costCents, p.priceCents]), [['Cabo', 11, 800, 2500], ['Tela', 2, 27_000, 40_000]]);
  assert.deepEqual((await staff<BillList>('GET', '/admin/bills')).data.open.map((b) => [b.description, b.due]), [['Nota 1234, Peças, parcela 1 de 2', '2026-12-31'], ['Nota 1234, Peças, parcela 2 de 2', '2027-01-31']]);
  assert.equal((await send(staff, { key: '', items: [items[0]] })).status, 201, 'nota sem chave não trava a próxima');
  assert.equal((await send(staff, { key: '', items: [items[0]] })).status, 201);
});

test('histórico do aparelho ignora traços e espaços no número de série', async () => {
  const { staff, id } = await setup();
  const visits = async (serial: string) => (await staff<DeviceVisit[]>('GET', `/devices?serial=${encodeURIComponent(serial)}`)).data.map((v) => v.id);
  assert.deepEqual(await visits('sn secreto'), [id]);
  assert.deepEqual(await visits('SECRETO'), []);
  assert.deepEqual(await visits('-'), []);
});

test('conta mensal paga vira despesa e agenda a próxima; desfazer reabre sem duplicar', async () => {
  assert.deepEqual([nextMonth('2026-01-31', 31), nextMonth('2026-02-28', 31), nextMonth('2026-12-10', 10)], ['2026-02-28', '2026-03-31', '2027-01-10']);
  const { app, staff } = await setup();
  const bill = { kind: 'bills', description: 'Aluguel', amountCents: 150_000, due: addDays(today, -1), monthly: true };
  const { data: created } = await staff<BillList>('POST', '/admin/bills', bill);
  await staff('POST', '/admin/bills', { ...bill, description: 'Internet', monthly: false, due: addDays(today, 30) });
  const id = created.open[0]!.id;
  assert.deepEqual((await staff<Dashboard>('GET', '/dashboard')).data.bills, { count: 1, cents: 150_000, late: 1 });
  const tech = await technician(app, staff);
  assert.equal((await tech<Dashboard>('GET', '/dashboard')).data.bills, null);
  assert.equal((await tech('GET', '/admin/bills')).status, 403);
  const pay = () => staff<BillList>('POST', `/admin/bills/${id}/pay`, { method: 'pix', amountCents: 151_000 });
  const paid = (await pay()).data;
  assert.deepEqual([paid.open.length, paid.paid[0]!.paidCents, paid.paid[0]!.paidDay], [2, 151_000, today]);
  assert.equal((await pay()).status, 409);
  assert.equal((await report(staff)).expenses[0]!.cents, 151_000);
  assert.equal((await staff('POST', `/admin/cash/${today}/expenses/1/void`)).status, 200);
  assert.equal((await staff<BillList>('GET', '/admin/bills')).data.open.length, 3);
  assert.equal((await pay()).data.open.length, 2, 'a conta do mês seguinte não aparece duas vezes');
  await staff('POST', `/admin/cash/${today}/closing`, { openingCents: 0, countedCents: 0 });
  const other = (await staff<BillList>('GET', '/admin/bills')).data.open[0]!.id;
  assert.equal((await staff('POST', `/admin/bills/${other}/pay`, { method: 'cash', amountCents: 1 })).status, 409);
  assert.equal((await staff<BillList>('POST', `/admin/bills/${other}/cancel`)).data.open.length, 1);
});

test('aparelhos esquecidos aparecem depois de 30 dias, com os avisos registrados', async () => {
  const db = openDb(':memory:');
  const app = createApp(db);
  const staff = client(app);
  await staff('POST', '/setup', admin);
  const ids = [];
  for (const days of [29, 30, 90]) {
    const { id } = (await staff<{ id: number }>('POST', '/orders', order)).data;
    await staff('POST', `/orders/${id}/status`, { status: 'ready' });
    db.prepare('UPDATE orders SET ready_at = ? WHERE id = ?').run(new Date(`${addDays(today, -days)}T12:00:00`).toISOString(), id);
    ids.push(id);
  }
  const list = async () => (await staff<ForgottenOrder[]>('GET', '/forgotten')).data;
  assert.deepEqual((await list()).map((o) => [o.id, o.notices]), [[ids[2], 0], [ids[1], 0]]);
  assert.equal((await staff<Dashboard>('GET', '/dashboard')).data.forgotten, 2);
  const { data } = await staff<OrderDetail>('POST', `/orders/${ids[1]}/notices`, { kind: 'forgotten' });
  assert.equal(data.events[0]!.public, false);
  assert.equal((await list())[1]!.notices, 1);
  assert.equal((await staff('POST', '/orders/999/notices', { kind: 'forgotten' })).status, 404);
});

test('contagem ajusta as diferenças e recusa peça que teve movimento', async () => {
  const { staff } = await setup();
  for (const name of ['A', 'B', 'C']) await staff('POST', '/parts', { name, quantity: 5, minQuantity: 0, costCents: 100, priceCents: 200 });
  const count = (...items: [number, number, number][]) => staff<{ adjusted?: number; error?: string }>('POST', '/parts/count', { items: items.map(([partId, expected, counted]) => ({ partId, expected, counted })) });
  const quantities = async () => (await staff<Part[]>('GET', '/parts')).data.map((p) => p.quantity);
  const conflict = await count([1, 5, 3], [2, 6, 6]);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await quantities(), [5, 5, 5]);
  assert.equal((await count([1, 5, 3], [2, 5, 5], [3, 5, 8])).data.adjusted, 2);
  assert.deepEqual(await quantities(), [3, 5, 8]);
  assert.deepEqual(await history(staff, 'stock'), ['C: contagem mudou a quantidade de 5 para 8', 'A: contagem mudou a quantidade de 5 para 3']);
});

test('auditoria mostra o que mudou e só abre para administradores', async () => {
  const { app, staff } = await setup();
  const part = { name: 'Tela', minQuantity: 0, costCents: 100, priceCents: 1000 };
  await staff('POST', '/parts', { ...part, quantity: 1 });
  await staff('PUT', '/parts/1', part);
  assert.deepEqual(await history(staff), [], 'salvar sem mudar não registra');
  await staff('PUT', '/parts/1', { ...part, priceCents: 1500 });
  const shop = await shopBody(staff);
  await staff('PUT', '/admin/shop', { ...shop, pixKeyType: 'email', pixKey: 'loja@exemplo.com', pixCity: 'Santos' });
  const tech = await technician(app, staff);
  await staff('PUT', '/admin/users/2', { name: 'Téo', email: 'teo@loja.com', role: 'technician', active: true, commissionBps: 1250 });
  assert.deepEqual(await history(staff), ['Téo: Comissão: de 0% para 12,5%', 'Téo cadastrado como técnico, comissão de 0%',
    'Chave Pix: de vazio para loja@exemplo.com; Cidade: de vazio para Santos', 'Tela: Preço: de R$ 10,00 para R$ 15,00']);
  assert.equal((await history(staff, 'users')).length, 2);
  assert.equal((await tech('GET', '/admin/audit')).status, 403);
});

test('qualquer cor escolhida mantém o texto legível', async () => {
  for (const color of [...PRESET_COLORS.map(([, c]) => c), '#ffff00', '#ffffff', '#000000', '#7fffd4']) {
    const t = themeColors(color);
    assert.ok(contrast(t.primary, '#ffffff') >= 5.4, `${color} com texto branco`);
    assert.ok(contrast(t['primary-dark'], '#ffffff') >= 8.9, `${color} no menu`);
    assert.ok(contrast(t.primary, t.bg) >= 4.5 && contrast(t.primary, t['primary-soft']) >= 4.5, `${color} em links`);
    assert.ok(contrast('#52615b', t.bg) >= 4.5, `${color} com texto secundário`);
  }
  for (const [, c] of PRESET_COLORS) assert.equal(themeColors(c).primary, c, `${c} aparece como foi escolhida`);
  const { staff, guest, detail } = await setup();
  assert.equal((await staff('PUT', '/admin/theme', { color: 'red;}' })).status, 400);
  assert.equal((await staff<Shop>('PUT', '/admin/theme', { color: '#1D4F91' })).data.themeColor, '#1d4f91');
  assert.equal((await guest<Session>('GET', '/session')).data.shop.themeColor, '#1d4f91');
  assert.equal((await guest<{ shop: Shop }>('GET', `/public/${(await detail()).token}`)).data.shop.themeColor, '#1d4f91');
});

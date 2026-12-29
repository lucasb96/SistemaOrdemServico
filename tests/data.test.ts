import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { createApp } from '../server/app.ts';
import { openDb, SCHEMA_VERSION } from '../server/db.ts';
import { localDay } from '../server/http.ts';
import { workbook } from '../server/xlsx.ts';
import type { AuditList, Customer, OrderDetail, Part, Report } from '../shared/domain.ts';
import { customerRows, guessColumns, type ImportResult, partRows } from '../shared/importer.ts';
import { readCsv, readSheet } from '../shared/sheet.ts';
import { admin, client, items, setup } from './helpers.ts';

const latin = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));

test('lê xlsx e CSV do Excel em português, com aspas, acentos e linhas vazias', async () => {
  const xlsx = await readSheet(workbook([{ name: 'Clientes', header: ['Nome', 'Telefone', 'Preço'], widths: [9, 9, 9], rows: [['Zé & <Cia>', '11955550100', { money: 123450 }], [], ['Ana', null, { money: 1230 }]] }]));
  assert.deepEqual(xlsx, [{ line: 1, cells: ['Nome', 'Telefone', 'Preço'] }, { line: 2, cells: ['Zé & <Cia>', '11955550100', '1234,5'] }, { line: 4, cells: ['Ana', '', '12,3'] }]);
  assert.deepEqual((await readSheet(latin('Nome;Observação\r\n"Silva; ""Zé""";"duas\r\nlinhas"\r\n\r\nJoão;x'))).map((r) => r.cells), [['Nome', 'Observação'], ['Silva; "Zé"', 'duas\nlinhas'], ['João', 'x']]);
  assert.deepEqual(readCsv('a,b\n"1,5",2'), [['a', 'b'], ['1,5', '2']]);
  await assert.rejects(readSheet(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /formato antigo/);
  await assert.rejects(readSheet(new Uint8Array([0x50, 0x4b, 3, 4])), /incompleto/);
});

test('importa clientes: acha as colunas, completa o DDD e mostra o que ficou de fora', async () => {
  const { staff } = await setup();
  const columns = guessColumns('customers', ['Código', 'Nome do Cliente', 'Tel. Fixo', 'Celular', 'CPF/CNPJ', 'E-mail', 'Obs.']);
  assert.deepEqual(columns, { name: 1, phone: 3, email: 5, document: 4, notes: 6 });
  const lines = [['1', 'Rui Costa', '', '95555-0300', '', 'rui@', 'Cliente antigo'], ['2', 'Bia de novo', '', '11 5555 0100', '', '', ''], ['3', '', '', '11955550301', '', '', ''], ['4', 'Sem fone', '', '', '', '', ''], ['5', 'Rui repetido', '', '11955550300', '', '', '']].map((cells, i) => ({ line: i + 2, cells }));
  const rows = customerRows(lines, columns, '11');
  const send = (check: boolean) => staff<ImportResult>('POST', '/admin/import/customers', { check, rows });
  const preview = (await send(true)).data;
  assert.deepEqual([preview.created, preview.skipped.map((s) => s.line)], [1, [3, 4, 5, 6]]);
  const names = async () => (await staff<Customer[]>('GET', '/customers')).data.map((c) => c.name);
  assert.deepEqual(await names(), ['Bia Souza'], 'a prévia não grava');
  await send(false);
  assert.deepEqual(await names(), ['Bia Souza', 'Rui Costa']);
  const rui = (await staff<Customer[]>('GET', '/customers?q=Rui')).data[0]!;
  assert.deepEqual([rui.phone, rui.email, rui.notes], ['(11) 95555-0300', '', 'Cliente antigo\nE-mail na planilha: rui@']);
  assert.equal((await send(false)).data.created, 0, 'importar de novo não repete');
});

test('importa peças: cadastra as novas com estoque e só muda preço das antigas se pedirem', async () => {
  const { app, staff } = await setup();
  await staff('POST', '/parts', { name: 'Bateria', sku: 'B1', quantity: 5, minQuantity: 1, costCents: 1000, priceCents: 2000 });
  const columns = guessColumns('parts', ['Cód. Barras', 'Descrição', 'Qtd. Estoque', 'Estoque Mín.', 'Preço de Custo', 'Preço de Venda']);
  assert.deepEqual(columns, { name: 1, sku: 0, quantity: 2, minQuantity: 3, costCents: 4, priceCents: 5, supplier: -1 });
  const lines = [['b1', 'Bateria nova', '9', '', '', '35,00'], ['C2', 'Cabo', '3,00', '1', '4,5', 'R$ 1.020,00'], ['C2', 'Cabo 2', '1', '', '', ''], ['', 'Fone', '1,5', '', '', ''], ['', 'Capa', '2', '', 'grátis', '']].map((cells, i) => ({ line: i + 2, cells }));
  const rows = partRows(lines, columns);
  const send = (update: boolean, check = false) => staff<ImportResult>('POST', '/admin/import/parts', { check, update, rows });
  assert.deepEqual((await send(false, true)).data.skipped.map((s) => [s.line, s.reason]), [[2, 'Já está no estoque'], [4, 'Repetida na planilha'], [5, 'Quantidade inválida'], [6, 'Valor inválido.']]);
  assert.deepEqual((({ created, updated }) => [created, updated])((await send(true)).data), [1, 1]);
  const parts = (await staff<Part[]>('GET', '/parts')).data.map((p) => [p.name, p.quantity, p.costCents, p.priceCents]);
  assert.deepEqual(parts, [['Bateria', 5, 1000, 3500], ['Cabo', 3, 450, 102000]]);
  const other = client(app);
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician' });
  await other('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  assert.equal((await other('POST', '/admin/import/parts', { check: true, update: false, rows })).status, 403);
});

test('LGPD: entrega a cópia dos dados e apaga a pessoa sem mexer nos valores', async () => {
  const { app, staff, id, detail, guest } = await setup();
  const token = (await detail()).token;
  await staff('PUT', `/orders/${id}/items`, { items });
  await staff('POST', `/orders/${id}/quote`, { action: 'send' });
  await guest('POST', `/public/${token}/decision`, { decision: 'approved', name: 'Bia Souza', version: 1 });
  await staff('POST', `/orders/${id}/notes`, { message: 'Bia pediu para ligar no trabalho', public: false });
  const login = await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: admin.email, password: admin.password }) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  await app.request(`/api/orders/${id}/photos/in`, { method: 'POST', headers: { 'content-type': 'image/jpeg', cookie }, body: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]) });
  const erase = () => staff('POST', '/admin/customers/1/erase');
  assert.equal((await erase()).status, 409, 'ordem em andamento');
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal((await erase()).status, 409, 'valor em aberto');
  await staff('POST', `/orders/${id}/payments`, { kind: 'payment', method: 'cash', amountCents: 2100 });

  const file = await app.request('/api/admin/customers/1/export', { headers: { cookie } });
  assert.equal(file.headers.get('content-type'), 'application/zip');
  const zip = Buffer.from(await file.arrayBuffer());
  assert.ok(zip.includes('dados.xlsx') && zip.includes('fotos/ordem-0001-entrada-1.jpg'));
  const inner = await readSheet(new Uint8Array(inflateRawSync(zip.subarray(30 + 'dados.xlsx'.length))));
  assert.deepEqual(inner[1]!.cells, ['Nome', 'Bia Souza']);

  const before = (await staff<Report>('GET', `/admin/reports?from=${localDay()}&to=${localDay()}`)).data;
  assert.equal((await erase()).status, 200);
  assert.equal((await erase()).status, 409);
  const after = (await staff<OrderDetail>('GET', `/orders/${id}`)).data;
  assert.deepEqual([after.customer.name, after.customer.phone, after.serial, after.photos.length], ['Cliente removido', '', '', 0]);
  assert.doesNotMatch(JSON.stringify(after), /Bia|95555|SECRETO|Não liga/);
  assert.equal((await guest('GET', `/public/${token}`)).status, 404, 'o link antigo para de abrir');
  assert.deepEqual((await staff<Report>('GET', `/admin/reports?from=${localDay()}&to=${localDay()}`)).data, before);
  assert.equal((await staff<Customer[]>('GET', '/customers')).data.length, 0);
  assert.doesNotMatch(JSON.stringify((await staff<AuditList>('GET', '/admin/audit')).data), /Bia/);
  assert.equal((await staff('POST', '/sales', { customerId: 1, payments: [{ method: 'cash', amountCents: 1 }], items: [{ description: 'x', quantity: 1, unitCents: 1 }] })).status, 400);
});

test('banco da versão 8 ganha o esquema novo sem mudar totais', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bancada-')), 'loja.db');
  const old = openDb(path, 8);
  old.exec(`INSERT INTO users (name, email, password_hash, role) VALUES ('Ana', 'a@a.com', 'x', 'admin'); INSERT INTO customers (name, phone, created_at) VALUES ('Bia', '1', '2026-01-01T00:00:00Z');
    INSERT INTO orders (customer_id, token, device_type, brand, model, serial, accessories, condition, reported_issue, status, created_at) VALUES (1, 't', 'Celular', '', '', '', '', '', 'x', 'ready', '2026-01-01T00:00:00Z');
    INSERT INTO order_items (order_id, kind, description, quantity, unit_cents) VALUES (1, 'service', 'Reparo', 2, 500);`);
  old.close();
  const db = openDb(path);
  assert.equal(SCHEMA_VERSION, 10);
  assert.deepEqual({ ...db.prepare('SELECT SUM(quantity * unit_cents) total, MIN(chosen) chosen, MAX(choice) choice FROM order_lines').get() }, { total: 1000, chosen: 1, choice: '' });
  assert.equal((await createApp(db).request('/api/public/t')).status, 200);
  db.close();
});

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { createBackups } from '../server/backup.ts';
import { openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import type { BackupStatus, CashDay, Dashboard, OrderDetail, OrderList, Part, Report, Sale, Service } from '../shared/domain.ts';
import { admin, client, items, order, setup } from './helpers.ts';

const today = localDay();
const part = { name: 'Película', quantity: 5, minQuantity: 1, costCents: 500, priceCents: 3000 };

test('venda de balcão baixa o estoque, entra no caixa e no relatório, e o cancelamento desfaz', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', part);
  const stock = async () => (await staff<Part[]>('GET', '/parts')).data[0]!.quantity;
  const sell = (quantity: number, method = 'cash') => staff<{ id: number }>('POST', '/sales', { payments: [{ method, amountCents: quantity * 2500 + 1000 }], items: [{ description: 'Película', quantity, unitCents: 2500, partId: 1 }, { description: 'Aplicação', quantity: 1, unitCents: 1000 }] });
  assert.equal((await sell(6)).status, 409);
  assert.equal(await stock(), 5, 'falha não deixa nada pela metade');
  assert.equal((await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 1 }], items: [] })).status, 400);
  await sell(2); // 60,00
  const second = (await sell(1, 'pix')).data.id; // 35,00
  assert.equal(await stock(), 2);
  const report = async () => (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
  assert.deepEqual([(await report()).sales, (await report()).salesCents, (await report()).salesCostCents], [2, 9500, 1500]);
  assert.equal((await staff('POST', `/sales/${second}/void`)).status, 200);
  assert.equal((await staff('POST', `/sales/${second}/void`)).status, 409);
  assert.equal(await stock(), 3);
  assert.deepEqual((await report()).received, [{ method: 'cash', cents: 6000 }]);
  assert.deepEqual((await staff<Sale[]>('GET', `/sales/${today}`)).data.map((s) => [s.totalCents, s.voided]), [[6000, false], [3500, true]]);
});

test('despesas saem do dinheiro esperado e respeitam o caixa fechado', async () => {
  const { app, staff } = await setup();
  const path = `/admin/cash/${today}`;
  const spend = (method: string, amountCents: number, kind = 'bills') => staff<CashDay>('POST', `${path}/expenses`, { kind, description: 'Conta de luz', method, amountCents });
  await staff('POST', '/sales', { payments: [{ method: 'cash', amountCents: 5000 }], items: [{ description: 'Capinha', quantity: 1, unitCents: 5000 }] });
  await spend('cash', 1200); await spend('pix', 700, 'parts');
  await spend('cash', 300);
  assert.equal((await staff('POST', `${path}/expenses/3/void`)).status, 200);
  assert.equal((await staff('POST', `${path}/expenses/3/void`)).status, 409);
  const closed = await staff<CashDay>('POST', `${path}/closing`, { openingCents: 1000, countedCents: 4800 });
  assert.equal(closed.data.closing!.expectedCents, 4800);
  assert.equal((await spend('cash', 100)).status, 409);
  assert.equal((await staff('POST', `${path}/expenses/1/void`)).status, 409);
  assert.equal((await staff('POST', '/sales', { payments: [{ method: 'pix', amountCents: 5000 }], items: [{ description: 'Capinha', quantity: 1, unitCents: 5000 }] })).status, 409);
  const report = (await staff<Report>('GET', `/admin/reports?from=${today}&to=${today}`)).data;
  assert.deepEqual(report.expenses, [{ kind: 'bills', cents: 1200 }, { kind: 'parts', cents: 700 }]);
  await staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician' });
  const tech = client(app);
  await tech('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  assert.equal((await tech('POST', `${path}/expenses`, { kind: 'other', description: 'x', method: 'cash', amountCents: 1 })).status, 403);
});

test('serviços prontos guardam preço e peça', async () => {
  const { staff } = await setup();
  await staff('POST', '/parts', part);
  assert.equal((await staff('POST', '/services', { name: 'Troca de tela', priceCents: 12000, partId: 9 })).status, 400);
  assert.equal((await staff('POST', '/services', { name: 'Troca de tela', priceCents: 12000, partId: 1 })).status, 201);
  assert.equal((await staff('PUT', '/services/1', { name: 'Troca de tela', priceCents: 13000, partId: 1, active: false })).status, 200);
  assert.deepEqual((await staff<Service[]>('GET', '/services')).data, [{ id: 1, name: 'Troca de tela', priceCents: 13000, partId: 1, partName: 'Película', active: false }]);
});

test('senha do aparelho: só a equipe vê, não entra no histórico e some na entrega', async () => {
  const { staff, guest } = await setup();
  const { id } = (await staff<{ id: number }>('POST', '/orders', { ...order, unlock: { kind: 'text', value: 'segredo-9182' } })).data;
  const get = async () => (await staff<OrderDetail>('GET', `/orders/${id}`)).data;
  assert.deepEqual((await get()).unlock, { kind: 'text', value: 'segredo-9182' });
  assert.ok(!JSON.stringify((await staff<OrderList>('GET', '/orders')).data).includes('segredo'));
  assert.ok(!JSON.stringify((await guest('GET', `/public/${(await get()).token}`)).data).includes('segredo'));
  const put = (value: string) => staff('PUT', `/orders/${id}/unlock`, { unlock: { kind: 'pattern', value } });
  for (const bad of ['123', '1123', '12340']) assert.equal((await put(bad)).status, 400, bad);
  assert.equal((await put('74159')).status, 200);
  assert.ok(!JSON.stringify((await get()).events).includes('74159'));
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.equal((await get()).unlock, null);
  assert.equal((await put('74159')).status, 409);
});

test('assinaturas: entrada antes de encerrar, retirada só com o aparelho pronto', async () => {
  const { staff, guest, id, detail } = await setup();
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const sign = async (stage: string, body: object = { name: 'Bia Souza', image }) => (await staff('POST', `/orders/${id}/signatures/${stage}`, body)).status;
  assert.equal(await sign('out'), 409);
  assert.equal(await sign('in', { name: 'Bia', image: 'data:image/png;base64,PHN2Zz4=' }), 400);
  assert.equal(await sign('in'), 201);
  await staff('POST', `/orders/${id}/status`, { status: 'ready' });
  assert.equal(await sign('out'), 201);
  await staff('POST', `/orders/${id}/status`, { status: 'delivered' });
  assert.deepEqual([await sign('in'), await sign('out')], [409, 409]);
  assert.deepEqual((await detail()).signatures.map((s) => [s.stage, s.name]), [['in', 'Bia Souza'], ['out', 'Bia Souza']]);
  assert.equal((await guest('GET', `/orders/${id}/signatures/in`)).status, 401);
});

test('painel separa atrasadas, de hoje, orçamentos parados, prontas e peças em falta', async () => {
  const db = openDb(':memory:');
  const staff = client(createApp(db));
  await staff('POST', '/setup', admin);
  const create = async (dueDate: string | null) => (await staff<{ id: number }>('POST', '/orders', { ...order, dueDate })).data.id;
  const late = await create(addDays(today, -1));
  const due = await create(today);
  const waiting = await create(null);
  const recent = await create(null);
  for (const id of [waiting, recent]) { await staff('PUT', `/orders/${id}/items`, { items }); await staff('POST', `/orders/${id}/quote`, { action: 'send' }); }
  db.prepare('UPDATE orders SET quote_sent_at = ? WHERE id = ?').run(new Date(Date.now() - 3 * 86_400_000).toISOString(), waiting);
  const ready = await create(addDays(today, -5));
  await staff('POST', `/orders/${ready}/status`, { status: 'ready' });
  await staff('POST', '/parts', { ...part, quantity: 1 });
  const { data } = await staff<Dashboard>('GET', '/dashboard');
  assert.deepEqual([data.late, data.today, data.waiting, data.ready].map((l) => l.map((o) => o.id)), [[late], [due], [waiting], [ready]]);
  assert.ok(data.ready[0]!.token && data.ready[0]!.customerPhone);
  assert.equal(data.lowParts.length, 1);
});

test('segunda cópia do backup e restauração com volta atrás', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bancada-'));
  const path = join(dir, 'loja.db');
  const db = openDb(path);
  const backups = createBackups(db, path, join(dir, 'backups'));
  const staff = client(createApp(db, backups));
  await staff('POST', '/setup', admin);
  await staff('POST', '/orders', order);
  const pen = join(dir, 'pendrive');
  const choose = (folder: string) => staff<BackupStatus>('PUT', '/admin/backup/copy', { dir: folder });
  for (const bad of [pen, 'relativa', dir]) assert.equal((await choose(bad)).status, 400, bad);
  mkdirSync(pen);
  const file = `loja-${today}.db`;
  assert.deepEqual((await choose(pen)).data.copy!.files, [file]);
  assert.ok(existsSync(join(pen, file)));

  renameSync(pen, `${pen}-fora`);
  const without = (await staff<BackupStatus>('POST', '/admin/backup')).data;
  assert.equal(without.error, '');
  assert.match(without.copy!.error, /não foi encontrada/);
  renameSync(`${pen}-fora`, pen);

  await staff('POST', '/orders', order);
  const restore = (source: string, name: string) => staff('POST', '/admin/backup/restore', { source, name });
  assert.equal((await restore('copy', '../loja.db')).status, 404);
  writeFileSync(join(pen, 'loja-2020-01-01.db'), 'lixo');
  assert.equal((await restore('copy', 'loja-2020-01-01.db')).status, 409);
  const count = () => db.prepare('SELECT count(*) n FROM orders').get()!.n;
  assert.equal(count(), 2, 'cópia danificada não altera nada');
  assert.equal((await restore('copy', file)).status, 200);
  assert.equal(count(), 1);
  assert.equal((await staff('GET', '/orders')).status, 401, 'todos entram de novo');
  await staff('POST', '/login', admin);
  assert.equal((await staff('POST', '/orders', order)).status, 201, 'continua gravando');
  const status = (await staff<BackupStatus>('GET', '/admin/backup')).data;
  assert.equal(status.copy!.dir, pen);
  const safety = status.files.find((f) => f.includes('antes-de-restaurar'))!;
  await restore('local', safety);
  assert.equal(count(), 2);
  assert.ok(!readdirSync(dir).some((f) => f.includes('.restaurar')));
  db.close();
  const reopened = openDb(path);
  assert.equal(reopened.prepare('SELECT count(*) n FROM orders').get()!.n, 2);
  assert.equal(reopened.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
  reopened.close();
});

test('restaura cópia de versão anterior, já atualizada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bancada-'));
  const path = join(dir, 'loja.db');
  mkdirSync(join(dir, 'backups'));
  const old = openDb(join(dir, 'backups', 'loja-2026-01-01.db'), 2);
  old.exec("UPDATE shop SET name = 'Antiga'");
  old.close();
  const db = openDb(path);
  await createBackups(db, path, join(dir, 'backups')).restore('local', 'loja-2026-01-01.db');
  assert.deepEqual({ ...db.prepare('SELECT name, backup_copy_dir dir FROM shop').get() }, { name: 'Antiga', dir: '' });
  assert.equal(db.prepare('SELECT count(*) n FROM sales').get()!.n, 0);
  db.close();
});

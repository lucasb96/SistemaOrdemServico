import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackups, moveBackups } from '../server/backup.ts';
import { openDb } from '../server/db.ts';
import { addDays, localDay } from '../server/http.ts';
import type { CashDay, OrderDetail, OrderList, Part, PublicOrder, Report } from '../shared/domain.ts';
import { client, order, setup } from './helpers.ts';

type Ctx = Awaited<ReturnType<typeof setup>>;
const status = (t: Ctx, s: string) => t.staff('POST', `/orders/${t.id}/status`, { status: s });
const quote = (t: Ctx, action: string) => t.staff('POST', `/orders/${t.id}/quote`, { action });
const pay = (t: Ctx, amountCents: number, method = 'cash', kind = 'payment') => t.staff('POST', `/orders/${t.id}/payments`, { kind, method, amountCents });
async function withPart(quantity: number, used = 2) {
  const t = await setup();
  await t.staff('POST', '/parts', { name: 'Tela', quantity, minQuantity: 1, costCents: 3000, priceCents: 5000 });
  const items = [{ kind: 'part', description: 'Tela', quantity: used, unitCents: 5000, partId: 1 }];
  assert.equal((await t.staff('PUT', `/orders/${t.id}/items`, { items })).status, 200);
  const stock = async () => (await t.staff<Part[]>('GET', '/parts')).data[0]!.quantity;
  return { ...t, items, stock };
}

test('estoque: sai no conserto, não sai duas vezes e volta ao reabrir ou cancelar', async () => {
  const t = await withPart(5);
  assert.equal(await t.stock(), 5, 'rascunho não baixa');
  await quote(t, 'send'); await quote(t, 'approve');
  assert.equal(await t.stock(), 5, 'aprovação não baixa');
  for (const s of ['repairing', 'ready', 'delivered']) { await status(t, s); assert.equal(await t.stock(), 3, s); }
  await status(t, 'diagnosing'); assert.equal(await t.stock(), 5);
  await status(t, 'repairing'); await quote(t, 'reopen'); assert.equal(await t.stock(), 5);
  await status(t, 'repairing');
  await t.staff('PUT', `/orders/${t.id}/items`, { items: [{ ...t.items[0], quantity: 4 }] }); assert.equal(await t.stock(), 1, 'edição ajusta a diferença');
  await status(t, 'canceled'); assert.equal(await t.stock(), 5);
});

test('estoque: falta de peça impede o conserto sem deixar nada pela metade', async () => {
  const t = await withPart(1);
  assert.equal((await status(t, 'repairing')).status, 409);
  assert.equal((await t.detail()).status, 'received');
  assert.equal(await t.stock(), 1);
  assert.equal((await t.staff('POST', '/parts/1/movements', { delta: -2, reason: 'Perda' })).status, 409);
  assert.equal((await t.staff('POST', '/parts/1/movements', { delta: 1, reason: 'Compra' })).status, 201);
  assert.equal((await status(t, 'repairing')).status, 200);
  assert.equal(await t.stock(), 0);
});

test('estoque: orçamento recusado devolvido ao cliente não consome peça', async () => {
  const t = await withPart(5);
  await quote(t, 'send'); await quote(t, 'reject'); await status(t, 'ready'); await status(t, 'delivered');
  assert.equal(await t.stock(), 5);
  assert.equal((await t.detail()).warrantyUntil, null);
  assert.equal((await pay(t, 100)).status, 409, 'nada a cobrar');
});

test('pagamentos respeitam o saldo, e devolução e estorno respeitam o que foi pago', async () => {
  const t = await withPart(5); // total de 100,00
  assert.equal((await pay(t, 10001)).status, 409);
  assert.equal((await pay(t, 0)).status, 400);
  assert.equal((await pay(t, 4000, 'pix')).status, 201);
  assert.equal((await pay(t, 6001)).status, 409);
  assert.equal((await pay(t, 4001, 'pix', 'refund')).status, 409);
  assert.equal((await pay(t, 1000, 'pix', 'refund')).status, 201);
  const [first, refund] = (await t.detail()).payments;
  const undo = (id: number) => t.staff('POST', `/orders/${t.id}/payments/${id}/void`);
  assert.equal((await undo(first!.id)).status, 409);
  assert.equal((await undo(refund!.id)).status, 200);
  assert.equal((await undo(refund!.id)).status, 409, 'só uma vez');
  assert.equal((await undo(first!.id)).status, 200);
  assert.equal((await pay(t, 10000)).status, 201);
  const { token } = await t.detail();
  const seen = (await t.guest<PublicOrder>('GET', `/public/${token}`)).data;
  assert.equal(seen.paidCents, 10000);
});

test('caixa: fechamento calcula o esperado e trava o dia até reabrir', async () => {
  const t = await withPart(5);
  await pay(t, 3000); await pay(t, 2000, 'pix'); await pay(t, 500, 'cash', 'refund');
  const path = `/admin/cash/${localDay()}`;
  const closed = await t.staff<CashDay>('POST', `${path}/closing`, { openingCents: 1000, countedCents: 3400 });
  assert.equal(closed.data.closing!.expectedCents, 3500);
  assert.equal((await t.staff('POST', `${path}/closing`, { openingCents: 0, countedCents: 0 })).status, 409);
  assert.equal((await pay(t, 100)).status, 409);
  assert.equal((await t.staff('POST', `/orders/${t.id}/payments/1/void`)).status, 409);
  await t.staff('DELETE', `${path}/closing`);
  assert.equal((await pay(t, 100)).status, 201);
  assert.equal((await t.staff('POST', `/admin/cash/${addDays(localDay(), 1)}/closing`, { openingCents: 0, countedCents: 0 })).status, 400);
});

test('garantia: abre ordem ligada à original somente dentro do prazo', async () => {
  const t = await setup();
  const claim = () => t.staff<{ id: number }>('POST', `/orders/${t.id}/warranty`, { reportedIssue: 'Voltou a falhar' });
  assert.equal((await claim()).status, 409, 'ainda não entregue');
  await status(t, 'delivered');
  assert.equal((await t.detail()).warrantyUntil, addDays(localDay(), 90));
  const { status: code, data } = await claim();
  assert.equal(code, 201);
  const copy = (await t.staff<OrderDetail>('GET', `/orders/${data.id}`)).data;
  assert.deepEqual([copy.warrantyOf, copy.serial, copy.status, copy.items.length], [t.id, order.serial, 'received', 0]);
  assert.deepEqual((await t.detail()).warrantyOrders, [data.id]);
  assert.notEqual(copy.token, (await t.detail()).token);
});

test('responsável, minhas ordens e áreas restritas ao administrador', async () => {
  const t = await setup();
  await t.staff('POST', '/admin/users', { name: 'Téo', email: 'teo@loja.com', password: 'senha-forte', role: 'technician' });
  const tech = client(t.app);
  await tech('POST', '/login', { email: 'teo@loja.com', password: 'senha-forte' });
  const mine = async () => (await tech<OrderList>('GET', '/orders?mine=1')).data;
  assert.equal((await mine()).orders.length, 0);
  assert.equal((await t.staff('PUT', `/orders/${t.id}/technician`, { technicianId: 99 })).status, 400);
  assert.equal((await tech('PUT', `/orders/${t.id}/technician`, { technicianId: 2 })).status, 200);
  assert.deepEqual([(await mine()).orders[0]!.technicianName, (await mine()).counts.received], ['Téo', 1]);
  for (const path of [`/admin/cash/${localDay()}`, `/admin/reports?from=${localDay()}&to=${localDay()}`, '/admin/backup']) assert.equal((await tech('GET', path)).status, 403);
  assert.equal((await tech('GET', '/parts')).status, 200);
});

test('relatório soma entregas, recebimentos e custo das peças do período', async () => {
  const t = await withPart(5);
  await t.staff('PUT', `/orders/${t.id}/technician`, { technicianId: 1 });
  await quote(t, 'send'); await quote(t, 'approve'); await pay(t, 10000); await pay(t, 1000, 'cash', 'refund'); await status(t, 'delivered');
  await t.staff('PUT', '/parts/1', { name: 'Tela', minQuantity: 1, costCents: 9999, priceCents: 5000 });
  const today = localDay();
  const report = async (from: string, to: string) => t.staff<Report>('GET', `/admin/reports?from=${from}&to=${to}`);
  const { data } = await report(today, today);
  assert.deepEqual([data.delivered, data.billedCents, data.partsCostCents, data.approved, data.rejected, data.opened], [1, 10000, 6000, 1, 0, 1]);
  assert.deepEqual(data.received, [{ method: 'cash', cents: 9000 }]);
  assert.deepEqual(data.technicians, [{ name: 'Ana', delivered: 1, billedCents: 10000, commissionCents: 0 }]);
  assert.equal((await report('2020-01-01', '2020-01-31')).data.delivered, 0);
  assert.equal((await report(today, '2020-01-01')).status, 400);
});

test('backup: cópia abre com os dados, mantém 7 e não apaga outros arquivos', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bancada-'));
  const db = openDb(join(dir, 'loja.db'));
  db.exec("UPDATE shop SET name = 'Copiada'");
  const target = join(dir, 'backups');
  const backups = createBackups(db, join(dir, 'loja.db'), target);
  await backups.run();
  for (let i = 1; i <= 9; i++) writeFileSync(join(target, `loja-2020-01-0${i}.db`), '');
  writeFileSync(join(target, 'loja-importante.db'), '');
  await backups.run();
  assert.equal(readdirSync(target).length, 8);
  assert.ok(existsSync(join(target, 'loja-importante.db')));
  const copy = openDb(join(target, `loja-${localDay()}.db`));
  assert.equal(copy.prepare('SELECT name FROM shop').get()!.name, 'Copiada');
  copy.close();
  assert.ok(backups.status().last);
  db.close();
});

test('backups antigos mudam de pasta sem substituir nem apagar nada', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bancada-'));
  const [from, to] = [join(dir, 'antiga'), join(dir, 'nova')];
  moveBackups(from, to);
  assert.ok(!existsSync(to), 'sem pasta antiga, não faz nada');
  mkdirSync(from); mkdirSync(to);
  writeFileSync(join(from, 'a.db'), 'a'); writeFileSync(join(from, 'b.db'), 'antigo'); writeFileSync(join(to, 'b.db'), 'novo');
  moveBackups(from, to);
  assert.deepEqual([readdirSync(from), readdirSync(to).sort(), readFileSync(join(to, 'b.db'), 'utf8')], [['b.db'], ['a.db', 'b.db'], 'novo']);
  writeFileSync(join(from, 'c.db'), 'c'); moveBackups(from, to);
  assert.ok(existsSync(join(from, 'b.db')));
});

test('banco da primeira versão é atualizado com cópia de segurança e garantia calculada', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bancada-')), 'v1.db');
  const old = openDb(path, 1);
  old.exec(`INSERT INTO customers (name, phone, created_at) VALUES ('Bia', '11955550100', '');
    INSERT INTO orders (customer_id, token, status, quote_status, device_type, brand, model, serial, accessories, condition, reported_issue, created_at, delivered_at)
      VALUES (1, 't', 'delivered', 'approved', 'Celular', '', '', '', '', '', 'x', '2026-01-01T12:00:00.000Z', '2026-01-10T12:00:00.000Z');
    INSERT INTO order_events (order_id, message, public, created_at) VALUES (1, 'Orçamento aprovado pelo link por Bia', 1, '2026-01-02T12:00:00.000Z')`);
  old.close();
  const db = openDb(path);
  assert.deepEqual({ ...db.prepare('SELECT warranty_until w, quote_decided_at q FROM orders').get() }, { w: '2026-04-10', q: '2026-01-02T12:00:00.000Z' });
  assert.equal(db.prepare('SELECT count(*) n FROM payments').get()!.n, 0);
  db.close();
  assert.ok(existsSync(`${path}.v1.bak`));
});

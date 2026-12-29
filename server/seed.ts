/** Recria data/demo.db com dados fictícios. Não toca no banco real. */
import { rmSync } from 'node:fs';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

for (const suffix of ['', '-wal', '-shm']) rmSync(`data/demo.db${suffix}`, { force: true });
const db = openDb('data/demo.db');
const app = createApp(db);
let cookie = '';

async function call<T = unknown>(method: string, path: string, body: unknown): Promise<T> {
  const res = await app.request(`/api${path}`, { method, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', cookie } });
  if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return (await res.json()) as T;
}
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

await call('POST', '/setup', { shopName: 'Oficina do Celular', name: 'Marina Prado', email: 'demo@bancada.app', password: 'demo1234' });
await call('PUT', '/admin/shop', {
  name: 'Oficina do Celular', phone: '(11) 5555-0100', address: 'Rua das Oficinas, 120', warrantyDays: 90, publicUrl: '',
  diagnosticFeeCents: 5000, debitFeeBps: 160, creditFeeBps: 390, pixKeyType: 'random', pixKey: '123e4567-e12b-12d1-a456-426655440000', pixCity: 'São Paulo',
  terms: 'Aparelhos não retirados em até 90 dias após o aviso poderão ter cobrança de armazenagem.',
});

for (const [name, email] of [['Téo Ramos', 'teo@bancada.app'], ['Lia Moura', 'lia@bancada.app']]) await call('POST', '/admin/users', { name, email, password: 'demo1234', role: 'technician', commissionBps: 1000 });
await call('POST', '/admin/users', { name: 'Nina Rocha', email: 'nina@bancada.app', password: 'demo1234', role: 'attendant' });
const parts: Record<string, number> = {};
for (const [index, [name, quantity, minQuantity, costCents, priceCents]] of ([['Bateria', 6, 2, 9500, 18000], ['Tela compatível', 1, 2, 27000, 48000], ['Conector de carga', 9, 3, 3500, 12000], ['Capinha transparente', 14, 4, 800, 3500], ['Película de vidro', 0, 5, 400, 3000]] as const).entries())
  parts[name] = (await call<{ id: number }>('POST', '/parts', { name, sku: `789000000010${index}`, quantity, minQuantity, costCents, priceCents, supplier: name === 'Capinha transparente' || name === 'Película de vidro' ? 'Acessórios & Cia' : 'Distribuidora Central' })).id;
await call('PUT', '/suppliers', { name: 'Distribuidora Central', phone: '(11) 5555-0190' });

type Seed = [string, string, string, string, string, string, number, string | null, [('service' | 'part'), string, number][], string[]];
const seeds: Seed[] = [
  ['Rafael Nogueira', '(11) 95555-0111', 'Notebook', 'Dell', 'Inspiron 15', 'Não liga depois de queda de energia', -1, 'Fonte interna em curto.', [['part', 'Conector de energia', 8900], ['service', 'Reparo na placa', 25000]], ['send', 'approve', 'repairing']],
  ['Camila Teixeira', '(11) 95555-0122', 'Celular', 'Samsung', 'Galaxy S23', 'Bateria acaba em poucas horas', 2, 'Bateria com desgaste.', [['part', 'Bateria', 18000], ['service', 'Troca de bateria', 8000]], ['send', 'approve', 'ready']],
  ['João Batista Alves', '(11) 95555-0133', 'Console', 'Sony', 'PlayStation 5', 'Desliga sozinho após 20 minutos', 4, null, [], ['diagnosing']],
  ['Beatriz Lemos', '(11) 95555-0144', 'Tablet', 'Apple', 'iPad 9', 'Não carrega', 1, 'Conector de carga oxidado.', [['part', 'Conector de carga', 12000], ['service', 'Troca do conector', 15000]], ['send', 'approve', 'delivered']],
  ['Pedro Sampaio', '(11) 95555-0155', 'Celular', 'Motorola', 'Edge 40', 'Sem som nas ligações', 5, null, [], []],
  ['Luciana Freitas', '(11) 95555-0166', 'Celular', 'Apple', 'iPhone 13', 'Tela trincada, toque falha no canto', 3, 'Tela danificada. Placa e câmera sem defeito.', [['part', 'Tela compatível', 48000], ['service', 'Troca de tela', 12000]], ['send']],
  ['Marcos Vieira', '(11) 95555-0177', 'Notebook', 'Lenovo', 'IdeaPad 3', 'Teclas não funcionam', 1, 'Teclado com oxidação.', [['part', 'Teclado', 21000], ['service', 'Troca de teclado', 14000]], ['send', 'approve', 'waiting_part']],
  ['Helena Duarte', '(11) 95555-0188', 'Celular', 'Xiaomi', 'Redmi Note 12', 'Não carrega', 0, 'Conector de carga quebrado.', [['part', 'Conector de carga', 12000], ['service', 'Troca do conector', 9000]], ['send', 'approve', 'delivered']],
];
for (const [index, [name, phone, deviceType, brand, model, reportedIssue, due, diagnosis, items, steps]] of seeds.entries()) {
  const device = { deviceType, brand, model, reportedIssue, dueDate: day(due), condition: 'Marcas de uso', accessories: 'Carregador' };
  const { id } = await call<{ id: number }>('POST', '/orders', { ...device, customer: { name, phone }, technicianId: 2 + (index % 2),
    checklist: { screen: reportedIssue.startsWith('Tela') ? 'fail' : 'ok', camera: 'ok', sound: reportedIssue.startsWith('Sem som') ? 'fail' : 'ok', buttons: 'ok', charging: 'untested' } });
  if (diagnosis) await call('PUT', `/orders/${id}`, { ...device, diagnosis });
  if (items.length) await call('PUT', `/orders/${id}/items`, { items: items.map(([kind, description, unitCents]) => ({ kind, description, unitCents, quantity: 1, partId: parts[description] ?? null })) });
  for (const step of steps)
    await (step === 'send' || step === 'approve' ? call('POST', `/orders/${id}/quote`, { action: step }) : call('POST', `/orders/${id}/status`, { status: step, ...(step === 'waiting_part' ? { part: { description: 'Teclado IdeaPad 3', supplier: 'Distribuidora Central', eta: day(2) } } : {}) }));
}
await call('POST', '/orders/1/payments', { kind: 'payment', method: 'pix', amountCents: 15000 });
await call('POST', '/orders/8/payments', { kind: 'payment', method: 'debit', amountCents: 10000 });
await call('POST', '/orders/4/payments', { kind: 'payment', method: 'cash', amountCents: 27000 });
for (const [name, priceCents, part] of [['Troca de bateria', 8000, 'Bateria'], ['Troca de tela', 12000, 'Tela compatível'], ['Limpeza interna', 9000, null]] as const)
  await call('POST', '/services', { name, priceCents, partId: part ? parts[part] : null });
await call('POST', '/sales', { payments: [{ method: 'cash', amountCents: 5000 }, { method: 'pix', amountCents: 2000 }], items: [{ description: 'Capinha transparente', quantity: 2, unitCents: 3500, partId: parts['Capinha transparente'] }] });
await call('PUT', '/orders/5/unlock', { unlock: { kind: 'pattern', value: '14789' } });
const now = new Date();
const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
await call('POST', `/admin/cash/${local}/expenses`, { kind: 'bills', description: 'Conta de luz', method: 'cash', amountCents: 18000 });
// Um aparelho pronto há mais de dois meses, de quem também tem outro cadastro com o mesmo telefone.
const { id: forgotten } = await call<{ id: number }>('POST', '/orders', { deviceType: 'Tablet', brand: 'Samsung', model: 'Galaxy Tab A8', serial: 'R9TT40ABCDE', reportedIssue: 'Tela apagada', customer: { name: 'Camila S. Teixeira', phone: '11 95555-0122' }, samePhone: true });
await call('POST', `/orders/${forgotten}/status`, { status: 'ready' });
db.prepare('UPDATE orders SET created_at = ?, ready_at = ? WHERE id = ?').run(new Date(Date.now() - 80 * 86_400_000).toISOString(), new Date(Date.now() - 66 * 86_400_000).toISOString(), forgotten);
for (const [kind, description, amountCents, due, monthly] of [['bills', 'Aluguel', 180_000, 2, true], ['bills', 'Internet', 12_990, -1, true], ['parts', 'Distribuidora Central, parcela 2 de 3', 64_000, 21, false]] as const)
  await call('POST', '/admin/bills', { kind, description, amountCents, due: day(due), monthly });
await call('PUT', `/parts/${parts['Bateria']}`, { name: 'Bateria', sku: '7890000000100', minQuantity: 2, costCents: 9500, priceCents: 18900, supplier: 'Distribuidora Central' });
db.prepare('UPDATE orders SET quote_sent_at = ?, quote_until = ? WHERE id = 6').run(new Date(Date.now() - 8 * 86_400_000).toISOString(), day(-1));
// Vendas com cliente, uma troca, e aparelhos usados: um à venda e um já vendido.
await call('POST', '/sales', { payments: [{ method: 'debit', amountCents: 3500 }], items: [{ description: 'Capinha transparente', quantity: 1, unitCents: 3500, partId: parts['Capinha transparente'] }], customer: { name: 'Otávio Reis', phone: '(11) 95555-0199' } });
const { items: [bought] } = await call<{ items: { id: number }[] }>('GET', '/sales/2', undefined);
await call('POST', '/sales', { payments: [{ method: 'cash', amountCents: 4500 }], items: [{ description: 'Carregador USB-C', quantity: 1, unitCents: 8000 }], exchange: { saleId: 2, items: [{ itemId: bought!.id, quantity: 1, restock: true }], reason: 'Modelo errado' } });
const usado = { deviceType: 'Celular', accessories: 'Carregador', document: '529.982.247-25', method: 'pix' };
await call('POST', '/used', { ...usado, brand: 'Apple', model: 'iPhone 11 64 GB', serial: '356789010000123', condition: 'Bateria em 79%, riscos leves na tela', buyCents: 85_000, priceCents: 149_000, customer: { name: 'Sérgio Lima', phone: '(11) 95555-0201' } });
await call('POST', '/used/1/costs', { kind: 'part', partId: parts['Bateria'], quantity: 1 });
await call('POST', '/used', { ...usado, brand: 'Samsung', model: 'Galaxy A54', serial: '356789010000456', condition: 'Ótimo estado', buyCents: 60_000, priceCents: 95_000, customer: { name: 'Paula Nunes', phone: '(11) 95555-0202' } });
await call('POST', '/sales', { payments: [{ method: 'pix', amountCents: 92_000 }], items: [{ description: 'Celular Samsung Galaxy A54, usado, série 356789010000456', quantity: 1, unitCents: 92_000, deviceId: 2 }], customer: { name: 'Igor Matos', phone: '(11) 95555-0203' } });
const { id: parada } = await call<{ id: number }>('POST', '/parts', { name: 'Tela Moto G7', sku: '7890000000105', quantity: 3, minQuantity: 0, costCents: 14_000, priceCents: 29_000, supplier: 'Distribuidora Central' });
db.prepare('UPDATE stock_movements SET created_at = ? WHERE part_id = ?').run(new Date(Date.now() - 130 * 86_400_000).toISOString(), parada);
db.close();
console.log('Demonstração pronta. Entre com demo@bancada.app e senha demo1234');

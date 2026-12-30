/** Recria data/demo.db com dados fictícios. Não toca no banco real. */
import { rmSync } from 'node:fs';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { addDays, localDay } from './http.ts';
import { CHECK_IDEAS, checkKey, checksFor, type ChecklistSetup, DEFAULT_CHECKLISTS } from '../shared/domain.ts';

for (const suffix of ['', '-wal', '-shm']) rmSync(`data/demo.db${suffix}`, { force: true });
const db = openDb('data/demo.db');
// Se o computador desligar no meio, é só recriar.
db.exec('PRAGMA synchronous = OFF');
const app = createApp(db);
let cookie = '';

async function call<T = unknown>(method: string, path: string, body: unknown): Promise<T> {
  const res = await app.request(`/api${path}`, { method, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', cookie } });
  if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return (await res.json()) as T;
}
const day = (offset: number) => addDays(localDay(), offset);

await call('POST', '/setup', { shopName: 'Oficina do Celular', name: 'Marina Prado', email: 'demo@bancada.app', password: 'demo1234' });
await call('PUT', '/admin/shop', {
  name: 'Oficina do Celular', phone: '(11) 5555-0100', address: 'Rua das Oficinas, 120', warrantyDays: 90, publicUrl: '',
  diagnosticFeeCents: 5000, debitFeeBps: 160, creditFeeBps: 390, installmentFees: [540, 620, 700, 780, 860, 940, 1020, 1100, 1180, 1260, 1340], pixKeyType: 'random', pixKey: '123e4567-e12b-12d1-a456-426655440000', pixCity: 'São Paulo',
  terms: 'Aparelhos não retirados em até 90 dias após o aviso poderão ter cobrança de armazenagem.',
});

for (const [name, email] of [['Téo Ramos', 'teo@bancada.app'], ['Lia Moura', 'lia@bancada.app']]) await call('POST', '/admin/users', { name, email, password: 'demo1234', role: 'technician', commissionBps: 1000 });
await call('POST', '/admin/users', { name: 'Nina Rocha', email: 'nina@bancada.app', password: 'demo1234', role: 'attendant' });
const checklists: ChecklistSetup[] = [...DEFAULT_CHECKLISTS, ...['Notebook', 'Console'].map((device) => ({ device, checks: CHECK_IDEAS[device]!.map(checkKey) }))];
await call('PUT', '/admin/lists', { checklists });
const FITS: Record<string, string> = { 'Tela compatível': 'iPhone 12, iPhone 13', 'Película de vidro': 'iPhone 12, iPhone 13, iPhone 13 Pro, Galaxy S23, Galaxy A54', 'Capinha transparente': 'iPhone 13, Galaxy S23', 'Conector de carga': 'Redmi Note 12, Moto G52, iPad 9' };
const parts: Record<string, number> = {};
for (const [index, [name, quantity, minQuantity, costCents, priceCents]] of ([['Bateria', 6, 2, 9500, 18000], ['Tela compatível', 1, 2, 27000, 48000], ['Conector de carga', 9, 3, 3500, 12000], ['Capinha transparente', 14, 4, 800, 3500], ['Película de vidro', 0, 5, 400, 3000]] as const).entries())
  parts[name] = (await call<{ id: number }>('POST', '/parts', { name, sku: `789000000010${index}`, quantity, minQuantity, costCents, priceCents, fits: FITS[name] ?? '', supplier: name === 'Capinha transparente' || name === 'Película de vidro' ? 'Acessórios & Cia' : 'Distribuidora Central' })).id;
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
  const checks = checksFor(checklists, deviceType);
  const fault = { Tela: 'screen', 'Sem som': 'sound', 'Não liga': 'Liga', Desliga: 'Ruído ou superaquecimento', Teclas: 'Teclado' } as Record<string, string>;
  const failed = Object.entries(fault).find(([start]) => reportedIssue.startsWith(start))?.[1];
  const { id } = await call<{ id: number }>('POST', '/orders', { ...device, shelf: `Prateleira ${'ABC'[index % 3]}${1 + (index % 4)}`, customer: { name, phone, source: ['Indicação', 'Instagram', 'Google', 'Indicação', 'Passou na frente', 'Instagram', '', 'Indicação'][index] }, technicianId: 2 + (index % 2),
    checklist: Object.fromEntries(checks.map((k, i) => [k, k === failed ? 'fail' : i === checks.length - 1 ? 'untested' : 'ok'])) });
  if (diagnosis) await call('PUT', `/orders/${id}`, { ...device, diagnosis });
  if (items.length) await call('PUT', `/orders/${id}/items`, { items: items.map(([kind, description, unitCents]) => ({ kind, description, unitCents, quantity: 1, partId: parts[description] ?? null })) });
  for (const step of steps) {
    if (step === 'delivered') await call('PUT', `/orders/${id}/checklist/out`, Object.fromEntries(checks.map((k) => [k, 'ok'])));
    await (step === 'send' || step === 'approve' ? call('POST', `/orders/${id}/quote`, { action: step }) : call('POST', `/orders/${id}/status`, { status: step, ...(step === 'waiting_part' ? { part: { description: 'Teclado IdeaPad 3', supplier: 'Distribuidora Central', eta: day(2) } } : {}) }));
  }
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
await call('POST', '/sales', { payments: [{ method: 'debit', amountCents: 3500 }], items: [{ description: 'Capinha transparente', quantity: 1, unitCents: 3500, partId: parts['Capinha transparente'] }], customer: { name: 'Otávio Reis', phone: '(11) 95555-0199', source: 'Passou na frente' } });
const { items: [bought] } = await call<{ items: { id: number }[] }>('GET', '/sales/2', undefined);
await call('POST', '/sales', { payments: [{ method: 'cash', amountCents: 4500 }], items: [{ description: 'Carregador USB-C', quantity: 1, unitCents: 8000 }], exchange: { saleId: 2, items: [{ itemId: bought!.id, quantity: 1, restock: true }], reason: 'Modelo errado' } });
const usado = { deviceType: 'Celular', accessories: 'Carregador', document: '529.982.247-25', method: 'pix' };
await call('POST', '/used', { ...usado, brand: 'Apple', model: 'iPhone 11 64 GB', serial: '356789010000123', condition: 'Bateria em 79%, riscos leves na tela', buyCents: 85_000, priceCents: 149_000, customer: { name: 'Sérgio Lima', phone: '(11) 95555-0201' } });
await call('POST', '/used/1/costs', { kind: 'part', partId: parts['Bateria'], quantity: 1 });
await call('POST', '/used', { ...usado, brand: 'Samsung', model: 'Galaxy A54', serial: '356789010000456', condition: 'Ótimo estado', buyCents: 60_000, priceCents: 95_000, customer: { name: 'Paula Nunes', phone: '(11) 95555-0202' } });
await call('POST', '/sales', { payments: [{ method: 'pix', amountCents: 92_000 }], items: [{ description: 'Celular Samsung Galaxy A54, usado, série 356789010000456', quantity: 1, unitCents: 92_000, deviceId: 2 }], customer: { name: 'Igor Matos', phone: '(11) 95555-0203', source: 'Instagram' } });
const { id: parada } = await call<{ id: number }>('POST', '/parts', { name: 'Tela Moto G7', sku: '7890000000105', quantity: 3, minQuantity: 0, costCents: 14_000, priceCents: 29_000, supplier: 'Distribuidora Central' });
db.prepare('UPDATE stock_movements SET created_at = ? WHERE part_id = ?').run(new Date(Date.now() - 130 * 86_400_000).toISOString(), parada);
// Orçamento com opções, venda a prazo com uma parcela vencida, peça separada, comissão paga e metas com o mês anterior.
const option = { deviceType: 'Celular', brand: 'Apple', model: 'iPhone 12', reportedIssue: 'Tela quebrada depois de uma queda', dueDate: day(3), condition: 'Tampa traseira sem danos', accessories: '' };
const { id: choice } = await call<{ id: number }>('POST', '/orders', { ...option, customer: { name: 'Renata Dias', phone: '(11) 95555-0211' }, technicianId: 3 });
await call('PUT', `/orders/${choice}`, { ...option, diagnosis: 'Só a tela foi atingida. A placa e a câmera estão em ordem.' });
await call('PUT', `/orders/${choice}/items`, { items: [
  { kind: 'part', description: 'Tela original', quantity: 1, unitCents: 89000, choice: 'Tela', chosen: false }, { kind: 'part', description: 'Tela compatível', quantity: 1, unitCents: 48000, choice: 'Tela', partId: parts['Tela compatível'] },
  { kind: 'service', description: 'Troca de tela', quantity: 1, unitCents: 12000 }, { kind: 'part', description: 'Película de vidro', quantity: 1, unitCents: 3000, optional: true, partId: parts['Película de vidro'] }] });
await call('PUT', `/orders/${choice}/discount`, { discountBps: 500 });
await call('POST', `/orders/${choice}/quote`, { action: 'send' });
const { id: held } = await call<{ id: number }>('POST', '/orders', { ...option, model: 'iPhone XR', reportedIssue: 'Bateria inchada', customer: { name: 'Davi Moreira', phone: '(11) 95555-0222' }, technicianId: 2 });
await call('PUT', `/orders/${held}/items`, { items: [{ kind: 'part', description: 'Bateria', quantity: 1, unitCents: 18900, partId: parts['Bateria'] }, { kind: 'service', description: 'Troca de bateria', quantity: 1, unitCents: 8000 }] });
for (const action of ['send', 'approve']) await call('POST', `/orders/${held}/quote`, { action });
await call('POST', '/sales', { payments: [{ method: 'pix', amountCents: 20_000 }], installments: [{ due: local, amountCents: 20_000 }, { due: day(30), amountCents: 20_000 }], items: [{ description: 'Caixa de som Bluetooth', quantity: 1, unitCents: 60_000 }], customer: { name: 'Vera Campos', phone: '(11) 95555-0233', source: 'Google' } });
db.prepare('UPDATE sale_installments SET due = ? WHERE sale_id = 5 AND number = 1').run(day(-4));
const instant = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();
db.prepare('UPDATE orders SET created_at = ?, delivered_at = ? WHERE id = 4').run(instant(-6), instant(-4));
await call('POST', '/admin/commissions', { technicianId: 3, until: day(-4), method: 'pix', totalCents: 2_700 });
await call('PUT', '/admin/goals', { revenueCents: 400_000, profitCents: 180_000, orders: 12 });
const past = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12).toISOString().slice(0, 10);
for (const [description, unitCents] of [['Smartwatch', 69_000], ['Fone Bluetooth', 24_000]] as const) {
  const { id } = await call<{ id: number }>('POST', '/sales', { payments: [{ method: 'credit', installments: 3, amountCents: unitCents }], items: [{ description, quantity: 1, unitCents }] });
  db.prepare('UPDATE sales SET day = ?, created_at = ? WHERE id = ?').run(past, `${past}T15:00:00.000Z`, id);
}
// Orçamento rápido, outra oficina, aparelho reserva, peça com defeito, garantia e empresa com fatura.
for (const [name, phone, brand, model, service, priceCents, ago] of [['Vera Pontes', '(11) 95555-0266', 'Motorola', 'Moto G52', 'Troca de tela', 38_000, 3], ['Caio Brito', '(11) 95555-0244', 'Samsung', 'Galaxy A32', 'Troca de bateria', 21_000, 0], ['Lúcia Prates', '(11) 95555-0255', 'Apple', 'iPhone 8', 'Troca de tela', 32_000, 12]] as const) {
  const { id } = await call<{ id: number }>('POST', '/estimates', { name, phone, deviceType: 'Celular', brand, model, service, priceCents });
  db.prepare('UPDATE estimates SET created_at = ? WHERE id = ?').run(instant(-ago), id);
  if (ago === 12) await call('POST', `/estimates/${id}/lost`, { reason: 'Achou caro' });
}
await call('POST', '/orders/3/outsourced', { provider: 'Placa Certa', phone: '(11) 5555-0177', description: 'Troca do chip de vídeo', costCents: 22_000, due: day(-1) });
db.prepare('UPDATE outsourced SET sent_day = ?').run(day(-5));
for (const [name, serial] of [['Moto G22 azul', '356789010000789'], ['Galaxy A03 preto', '356789010000790']]) await call('POST', '/loaners', { name, serial, notes: '' });
await call('POST', '/orders/5/loans', { loanerId: 1, due: day(5), condition: 'Sem riscos na tela', accessories: 'Carregador' });
await call('POST', '/claims', { partId: parts['Tela compatível'], quantity: 1, reason: 'Mancha no canto da tela', fromStock: true });
const { id: again } = await call<{ id: number }>('POST', '/orders/4/warranty', { reportedIssue: 'Voltou a não carregar' });
await call('PUT', `/orders/${again}/items`, { items: [{ kind: 'part', description: 'Conector de carga', quantity: 1, unitCents: 0, partId: parts['Conector de carga'] }] });
await call('POST', '/claims', { partId: parts['Conector de carga'], quantity: 1, reason: 'Parou em menos de uma semana', orderId: again, fromStock: false });
/** Espalha as etapas de uma ordem entregue entre dois dias, para o relatório de tempo. */
const spread = (id: number, from: number, to: number) => {
  const stages = db.prepare('SELECT id FROM order_stages WHERE order_id = ? ORDER BY id').all(id) as { id: number }[];
  for (const [i, s] of stages.entries()) db.prepare('UPDATE order_stages SET at = ? WHERE id = ?').run(instant(from + ((to - from) * i) / Math.max(1, stages.length - 1)), s.id);
  db.prepare('UPDATE orders SET created_at = ?, delivered_at = ? WHERE id = ?').run(instant(from), instant(to), id);
};
spread(4, -6, -4);
const fleet: number[] = [];
for (const [index, [deviceType, brand, model, reportedIssue, description, unitCents]] of ([['Notebook', 'Dell', 'Latitude 5420', 'Não liga', 'Reparo na placa', 42_000], ['Notebook', 'Lenovo', 'ThinkPad E14', 'Tela piscando', 'Troca do cabo da tela', 26_000], ['Impressora', 'HP', 'LaserJet 107w', 'Mancha o papel', 'Limpeza e troca do rolo', 19_000]] as const).entries()) {
  const { id } = await call<{ id: number }>('POST', '/orders', { deviceType, brand, model, reportedIssue, technicianId: 2, ...(index ? { customerId: (await call<{ customer: { id: number } }>('GET', `/orders/${fleet[0]}`, undefined)).customer.id } : { customer: { name: 'Contábil Horizonte', phone: '(11) 5555-0288', source: 'Indicação' } }) });
  fleet.push(id);
  if (!index) await call('PUT', `/customers/${(await call<{ customer: { id: number } }>('GET', `/orders/${id}`, undefined)).customer.id}/billing`, { days: 15 });
  await call('PUT', `/orders/${id}/items`, { items: [{ kind: 'service', description, quantity: 1, unitCents }] });
  for (const action of ['send', 'approve']) await call('POST', `/orders/${id}/quote`, { action });
  for (const status of ['repairing', 'ready', 'delivered']) await call('POST', `/orders/${id}/status`, { status });
  spread(id, -12 + index * 2, -5 + index * 2);
}
const { customer: company } = await call<{ customer: { id: number } }>('GET', `/orders/${fleet[0]}`, undefined);
await call('POST', `/companies/${company.id}/invoices`, { until: day(-3), due: day(9), totalCents: 68_000 });
await call('POST', `/admin/cash/${local}/movements`, { kind: 'in', reason: 'Troco para o dia', amountCents: 20_000 });
// Laudo e horários marcados.
await call('PUT', '/orders/1/report', { verdict: 'repairable', text: 'A fonte interna está em curto e não entrega tensão à placa. Os componentes da entrada de energia têm marcas de sobrecarga, compatíveis com a queda de energia relatada.\n\nNão há sinais de líquido, impacto ou abertura anterior do aparelho.' });
for (const [kind, name, phone, address, deviceType, model, notes, offset, time, technicianId] of [['shop', 'Aline Couto', '(11) 95555-0277', '', 'Celular', 'Galaxy S23', 'Trocar a película', 0, '15:30', null], ['visit', 'Escola Girassol', '(11) 5555-0299', 'Rua das Palmeiras, 45', 'Impressora', 'LaserJet 107w', 'Não puxa o papel', 1, '09:00', 2], ['shop', 'Bruno Sales', '(11) 95555-0288', '', 'Notebook', 'Aspire 5', 'Aumentar a memória', 2, '11:00', 3]] as const)
  await call('POST', '/appointments', { kind, name, phone, address, deviceType, model, notes, day: day(offset), time, technicianId });
db.close();
console.log('Demonstração pronta. Entre com demo@bancada.app e senha demo1234');

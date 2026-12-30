import type { MessageKind, Messages } from './messages.ts';
import { pixPayload } from './pix.ts';

export const STATUSES = [
  'received', 'diagnosing', 'awaiting_approval', 'approved', 'rejected',
  'waiting_part', 'repairing', 'ready', 'delivered', 'canceled',
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  received: 'Recebido',
  diagnosing: 'Em análise',
  awaiting_approval: 'Aguardando aprovação',
  approved: 'Orçamento aprovado',
  rejected: 'Orçamento recusado',
  waiting_part: 'Aguardando peça',
  repairing: 'Em conserto',
  ready: 'Pronto para retirada',
  delivered: 'Entregue',
  canceled: 'Cancelado',
};

/** Os demais status só mudam pelo fluxo do orçamento. */
export const MANUAL_STATUSES = [
  'received', 'diagnosing', 'waiting_part', 'repairing', 'ready', 'delivered', 'canceled',
] as const satisfies readonly Status[];
export type ManualStatus = (typeof MANUAL_STATUSES)[number];

export type QuoteStatus = 'none' | 'sent' | 'approved' | 'rejected';

/** Motivo pelo qual a mudança não é permitida, ou null se puder. */
export function statusBlock(quote: QuoteStatus, target: ManualStatus): string | null {
  if (quote === 'sent' && target !== 'canceled')
    return 'O orçamento está aguardando resposta. Registre a decisão ou reabra o orçamento.';
  if (quote === 'rejected' && (target === 'repairing' || target === 'waiting_part'))
    return 'O orçamento foi recusado. Reabra o orçamento antes de iniciar o conserto.';
  return null;
}

export interface Item {
  id: number; kind: 'service' | 'part'; description: string; quantity: number; unitCents: number; partId: number | null;
  /** Grupo em que o cliente escolhe um item só, como "Tela". Vazio nos itens comuns. */
  choice: string; /** O cliente pode aprovar sem este item. */ optional: boolean; /** Vale na ordem. Os outros aparecem, mas não são cobrados. */ chosen: boolean;
}
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const totalCents = (items: (Pick<Item, 'quantity' | 'unitCents'> & { chosen?: boolean })[]) =>
  items.reduce((sum, item) => (item.chosen === false ? sum : sum + item.quantity * item.unitCents), 0);
/** Lê "1.234,56", "1234.56" ou "R$ 80" em centavos. Devolve null se não for um valor. */
export function parseMoney(input: string): number | null {
  let v = input.replace(/R\$|\s/g, '');
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}
/** Desconto em percentual ou, com `discountBps` zero, em valor fixo. Nunca passa do total. */
export interface Discount { discountBps: number; discountCents: number }
export const discountOf = (d: Discount, cents: number) => Math.min(cents, d.discountBps ? Math.round((cents * d.discountBps) / 10_000) : d.discountCents);
/** Total da ordem, já com o desconto. */
export const orderTotal = (o: Discount & { items: Parameters<typeof totalCents>[0] }) => { const sum = totalCents(o.items); return sum - discountOf(o, sum); };
/** Divide um valor na proporção de cada parte, sem perder centavos e sem nenhuma parte passar do próprio peso. */
export function spreadCents(cents: number, weights: number[]) {
  const total = weights.reduce((n, w) => n + w, 0);
  let seen = 0;
  let given = 0;
  return weights.map((w) => { seen += w; const until = total ? Math.round((cents * seen) / total) : 0; const part = until - given; given = until; return part; });
}
type Choosable = Pick<Item, 'id' | 'choice' | 'optional' | 'chosen'>;
export const hasOptions = (items: Pick<Item, 'choice' | 'optional'>[]) => items.some((i) => i.choice !== '' || i.optional);
/** Troca a opção do grupo ou liga e desliga um item opcional. */
export const pickItem = <T extends Choosable>(items: T[], id: number): T[] => {
  const picked = items.find((i) => i.id === id);
  if (!picked) return items;
  return items.map((i) => (picked.choice ? (i.choice === picked.choice ? { ...i, chosen: i.id === id } : i) : i.id === id && i.optional ? { ...i, chosen: !i.chosen } : i));
};
/** Itens que valem com a escolha do cliente, ou o motivo de ela não servir. */
export function chooseItems<T extends Choosable>(items: T[], ids: number[]): T[] | string {
  const chosen = items.map((i) => ({ ...i, chosen: (!i.choice && !i.optional) || ids.includes(i.id) }));
  for (const group of new Set(items.map((i) => i.choice).filter(Boolean)))
    if (chosen.filter((i) => i.choice === group && i.chosen).length !== 1) return `Escolha uma opção de ${group}.`;
  return chosen.some((i) => i.chosen) ? chosen : 'Escolha pelo menos um item.';
}

export const METHODS = ['cash', 'pix', 'debit', 'credit'] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = { cash: 'Dinheiro', pix: 'Pix', debit: 'Débito', credit: 'Crédito' };
export interface Payment {
  id: number; orderId: number; kind: 'payment' | 'refund'; method: Method; /** Parcelas no cartão de crédito. */ installments: number; amountCents: number;
  day: string; createdAt: string; voided: boolean; author: string;
}
export const signedCents = (p: Payment) => (p.voided ? 0 : p.kind === 'refund' ? -p.amountCents : p.amountCents);
/** Taxa que a maquininha desconta. Fica gravada em cada recebimento, então mudar o percentual não altera meses anteriores. */
export const cardFee = (shop: FeeShop, method: Method, cents: number, installments = 1) =>
  Math.round(cents * (method === 'debit' ? shop.debitFeeBps : method === 'credit' ? creditBps(shop, installments) : 0) / 10_000);
type FeeShop = Pick<Shop, 'debitFeeBps' | 'creditFeeBps' | 'installmentFees'>;
export const MAX_CARD_INSTALLMENTS = 12;
/** Taxa do crédito no número de parcelas. Sem taxa própria, vale a do número de parcelas anterior. */
export function creditBps(shop: FeeShop, installments: number) {
  for (let n = installments; n > 1; n--) { const fee = shop.installmentFees[n - 2]; if (fee != null) return fee; }
  return shop.creditFeeBps;
}
export const methodText = (p: { method: Method; installments: number }) => (p.method === 'credit' && p.installments > 1 ? `Crédito em ${p.installments}x` : METHOD_LABEL[p.method]);
/** Divide sem perder centavos: a diferença fica na primeira parcela. */
export const splitCents = (cents: number, count: number) => Array.from({ length: count }, (_, i) => Math.floor(cents / count) + (i === 0 ? cents - Math.floor(cents / count) * count : 0));
/** DDD e os 8 últimos números, para reconhecer o mesmo telefone com ou sem +55 e o nono dígito. */
export const phoneKey = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  const local = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
  return local.slice(0, 2) + local.slice(-8);
};
/** Mesmo dia, `months` meses depois. O dia 31 cai no último dia dos meses menores. */
export function addMonths(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + months, 0));
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(date, last.getUTCDate())).padStart(2, '0')}`;
}
/** Quanto o cliente deve pela ordem. Com o orçamento recusado, só a taxa de diagnóstico; ordem cancelada não é cobrada. */
export const dueCents = (o: { status: Status; quoteStatus: QuoteStatus; diagnosticFeeCents: number }, total: number) =>
  (o.status === 'canceled' ? 0 : o.quoteStatus === 'rejected' ? o.diagnosticFeeCents : total);

/** Código Pix do saldo da ordem, ou null se não há o que pagar ou a loja não tem chave. */
export const orderPix = (shop: PixShop, id: number, cents: number) => shopPix(shop, `OS${String(id).padStart(4, '0')}`, cents);
type PixShop = Pick<Shop, 'name' | 'pixKey' | 'pixCity'>;
export const shopPix = (shop: PixShop, reference: string, cents: number) =>
  (shop.pixKey && cents > 0 ? pixPayload({ key: shop.pixKey, name: shop.name, city: shop.pixCity, cents, reference }) : null);

/** Testes feitos na entrada, na frente do cliente, e repetidos antes da entrega. Estes vêm com o sistema; os que a loja cria são guardados pelo próprio nome. */
const CHECK_LABEL: Record<string, string> = {
  screen: 'Tela e toque', camera: 'Câmera', sound: 'Som e microfone', buttons: 'Botões', charging: 'Carregamento',
};
export const checkLabel = (key: string) => (Object.hasOwn(CHECK_LABEL, key) ? CHECK_LABEL[key]! : key);
export const checkKey = (label: string) => Object.keys(CHECK_LABEL).find((k) => plain(CHECK_LABEL[k]!) === plain(label)) ?? label;
/** Lista de testes de um tipo de aparelho. `device` vazio vale para os tipos sem lista própria. */
export interface ChecklistSetup { device: string; checks: string[] }
export const DEFAULT_CHECKLISTS: ChecklistSetup[] = [{ device: '', checks: Object.keys(CHECK_LABEL) }];
/** Sugestões ao criar a lista de um tipo. */
export const CHECK_IDEAS: Record<string, string[]> = {
  Celular: ['Tela e toque', 'Câmera', 'Som e microfone', 'Botões', 'Carregamento', 'Wi-Fi e Bluetooth', 'Chip e sinal', 'Biometria ou rosto', 'Sinais de líquido'],
  Notebook: ['Liga', 'Tela', 'Teclado', 'Touchpad', 'Entradas USB', 'Webcam', 'Som e microfone', 'Wi-Fi', 'Bateria e carregador', 'Dobradiças'],
  Computador: ['Liga', 'Vídeo', 'Entradas USB', 'Rede', 'Som', 'Ruído ou superaquecimento'],
  Tablet: ['Tela e toque', 'Câmera', 'Som e microfone', 'Botões', 'Carregamento', 'Wi-Fi'],
  Console: ['Liga', 'Imagem na TV', 'Leitor de disco', 'Controle', 'Rede', 'Ruído ou superaquecimento'],
  Impressora: ['Liga', 'Puxa o papel', 'Qualidade da impressão', 'Scanner', 'Conexão'],
  TV: ['Liga', 'Imagem', 'Som', 'Entradas HDMI', 'Controle remoto', 'Rede'],
};
export const checksFor = (setups: ChecklistSetup[], deviceType: string) => {
  const type = plain(deviceType.trim());
  return (setups.find((s) => s.device && plain(s.device) === type) ?? setups.find((s) => !s.device) ?? DEFAULT_CHECKLISTS[0]!).checks;
};
export const CHECK_RESULTS = ['ok', 'fail', 'untested'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
export const CHECK_RESULT_LABEL: Record<CheckResult, string> = { ok: 'Funciona', fail: 'Com defeito', untested: 'Não testado' };
export type Checklist = Record<string, CheckResult>;
/** Testes que aparecem em qualquer uma das listas, na ordem em que foram feitos. */
export const checksOf = (...lists: (Checklist | null | undefined)[]) => [...new Set(lists.flatMap((list) => Object.keys(list ?? {})))];

export const TEXT_KINDS = ['issue', 'condition', 'diagnosis', 'report'] as const;
export type TextKind = (typeof TEXT_KINDS)[number];
export const TEXT_LABEL: Record<TextKind, string> = { issue: 'Defeito relatado', condition: 'Estado do aparelho', diagnosis: 'Diagnóstico', report: 'Laudo técnico' };
export type ReadyTexts = Record<TextKind, string[]>;
export const DEFAULT_TEXTS: ReadyTexts = {
  issue: ['Não liga', 'Não carrega', 'Tela quebrada', 'Bateria acaba rápido', 'Caiu na água'],
  condition: ['Sem marcas de uso', 'Riscos leves', 'Tela trincada', 'Tampa trincada', 'Amassado no canto'],
  diagnosis: ['Bateria com desgaste. Recomendada a troca.', 'Tela danificada. Placa sem defeito aparente.', 'Conector de carga com defeito.', 'Oxidação por contato com líquido.'],
  report: ['O aparelho apresenta sinais de contato com líquido, com oxidação na placa.', 'O dano é compatível com queda ou impacto.', 'Não há sinais de mau uso.', 'O custo do conserto se aproxima do valor de um aparelho equivalente.'],
};
export const DEFAULT_SOURCES = ['Indicação', 'Instagram', 'Google', 'Passou na frente', 'WhatsApp', 'Outro'];
export const DEFAULT_WARRANTY_TERMS = `A garantia cobre o serviço e as peças descritos neste termo, até a data indicada.

Ela não cobre defeitos sem relação com este conserto, nem danos causados por queda, impacto, líquido, uso de carregador inadequado ou abertura do aparelho por outra pessoa.

Para usar a garantia, traga o aparelho à loja com este termo ou informe o número da ordem. A loja avalia o defeito e refaz o serviço sem custo quando ele estiver coberto.

Este termo não diminui os direitos previstos no Código de Defesa do Consumidor.`;
export const warrantyTerms = (shop: Pick<Shop, 'warrantyTerms'>) => shop.warrantyTerms || DEFAULT_WARRANTY_TERMS;

export interface Part { id: number; name: string; sku: string; quantity: number; minQuantity: number; costCents: number; priceCents: number; active: boolean; supplier: string; /** Modelos em que serve, separados por vírgula. */ fits: string;
  /** Separadas para ordens aprovadas que ainda não começaram. Fazem parte de `quantity`. */ reserved: number }
const modelKey = (text: string) => plain(text).replace(/\b\d+\s?(gb|tb)\b/g, ' ').replace(/[^a-z0-9+]+/g, ' ').trim();
/** Diz se a peça serve no aparelho. "A12" vale para "Galaxy A12", mas "iPhone 12" não vale para "iPhone 12 Pro". */
export function fitsDevice(part: Pick<Part, 'fits'>, device: { brand: string; model: string }) {
  const model = modelKey(device.model);
  if (!model) return false;
  const full = `${modelKey(device.brand)} ${model}`.trim();
  return part.fits.split(/[,;\n]/).map(modelKey).some((fit) => fit !== '' && (fit === model || full.endsWith(` ${fit}`) || full === fit || fit.endsWith(` ${model}`)));
}
export const ROUNDINGS = ['none', 'whole', 'ninety'] as const;
export type Rounding = (typeof ROUNDINGS)[number];
export const ROUNDING_LABEL: Record<Rounding, string> = { none: 'Não arredondar', whole: 'Para cima, sem centavos', ninety: 'Para cima, terminando em ,90' };
/** `price`: muda o preço atual. `cost`: refaz o preço a partir do custo. */
export interface PriceRule { base: 'price' | 'cost'; bps: number; rounding: Rounding }
/** Preço novo, ou o atual quando não há de onde calcular. */
export function adjustPrice(p: Pick<Part, 'priceCents' | 'costCents'>, { base, bps, rounding }: PriceRule) {
  const from = base === 'cost' ? p.costCents : p.priceCents;
  if (!from) return p.priceCents;
  const cents = Math.max(0, Math.round((from * (10_000 + bps)) / 10_000));
  return rounding === 'whole' ? Math.ceil(cents / 100) * 100 : rounding === 'ninety' ? Math.max(0, Math.ceil((cents - 90) / 100)) * 100 + 90 : cents;
}
/** Peça de uma ordem aprovada: quanto falta retirar e quanto disso já está separado no estoque. */
export interface Reservation { partId: number; name: string; needed: number; covered: number }
/** O que falta comprar: peça do estoque ou, com `orderId`, a peça anotada em uma ordem. */
export interface ShoppingItem {
  partId: number | null; orderId: number | null; name: string; sku: string; supplier: string; stock: number | null; suggested: number; costCents: number;
  /** Ordens aprovadas que esperam a peça. */
  orders: number[]; orderedAt: string | null; orderedQuantity: number;
}
export interface ShoppingList { items: ShoppingItem[]; suppliers: { name: string; phone: string }[] }
export interface StockMovement { id: number; orderId: number | null; delta: number; reason: string; createdAt: string; author: string }
export interface CashDay {
  day: string; payments: Payment[]; sales: Sale[]; returns: SaleReturn[]; expenses: Expense[]; /** Parcelas de vendas a prazo recebidas no dia. */ receipts: InstallmentReceipt[]; movements: CashMovement[];
  closing: { openingCents: number; expectedCents: number; countedCents: number; note: string; createdAt: string; author: string } | null;
}
/** Sangria (`out`) ou reforço (`in`) da gaveta. Não é venda nem despesa. */
export interface CashMovement { id: number; kind: 'in' | 'out'; reason: string; amountCents: number; createdAt: string; voided: boolean; author: string }
export const CASH_MOVEMENT_LABEL = { in: 'Reforço', out: 'Sangria' } as const;
export const movedCents = (list: CashMovement[]) => list.reduce((n, m) => (m.voided ? n : n + (m.kind === 'in' ? m.amountCents : -m.amountCents)), 0);
/** Soma do dia, já descontadas as despesas. Sem `method`, soma todas as formas. */
export const cashTotals = (d: Pick<CashDay, 'payments' | 'sales' | 'returns' | 'expenses' | 'receipts'>, method?: Method) => {
  const pick = <T extends { method: Method; voided: boolean }>(list: T[]) => list.filter((x) => !x.voided && (!method || x.method === method));
  const sold = d.sales.filter((s) => !s.voided).flatMap((s) => s.payments).filter((p) => !method || p.method === method);
  const refunded = d.returns.filter((r) => !r.voided && (!method || r.method === method)).reduce((n, r) => n + r.amountCents, 0);
  const received = pick(d.payments).reduce((n, p) => n + signedCents(p), 0) + sold.reduce((n, p) => n + p.amountCents, 0) + pick(d.receipts).reduce((n, r) => n + r.amountCents, 0) - refunded;
  const spent = pick(d.expenses).reduce((n, e) => n + e.amountCents, 0);
  return { received, spent, balance: received - spent };
};

export interface SaleItem { id: number; description: string; quantity: number; unitCents: number; /** Parte do desconto da venda que coube a este item. */ discountCents: number; partId: number | null; deviceId: number | null; /** Quantidade já devolvida. */ returned: number }
const soldFor = (i: Pick<SaleItem, 'quantity' | 'unitCents' | 'discountCents'>, units: number) => units * i.unitCents - Math.round((i.discountCents * units) / i.quantity);
/** Quanto o cliente pagou por estas unidades, contadas depois das que já voltaram. */
export const returnCents = (i: Pick<SaleItem, 'quantity' | 'unitCents' | 'discountCents' | 'returned'>, units: number) => soldFor(i, i.returned + units) - soldFor(i, i.returned);
export interface SalePayment { method: Method; installments: number; amountCents: number }
export interface InstallmentReceipt {
  id: number; installmentId: number; saleId: number; number: number; method: Method; installments: number; amountCents: number; day: string; createdAt: string; voided: boolean; author: string; customerName: string;
}
/** Parcela de venda a prazo. `paidCents` soma o que foi recebido e o que uma devolução abateu. */
export interface SaleInstallment { id: number; number: number; due: string; amountCents: number; paidCents: number; abatedCents: number }
export interface OpenInstallment {
  id: number; saleId: number; number: number; count: number; due: string; openCents: number; customerId: number; customerName: string; customerPhone: string; lastNotice: string | null;
}
export const MAX_SALE_INSTALLMENTS = 24;
export interface Sale {
  id: number; day: string; payments: SalePayment[]; note: string; createdAt: string; voided: boolean; author: string; items: SaleItem[]; /** Já com o desconto. */ totalCents: number; discountCents: number;
  customerId: number | null; customerName: string | null; customerPhone: string | null; warrantyUntil: string | null;
  /** Parte paga com produtos devolvidos em uma troca. */
  creditCents: number;
  /** Parcelas da venda a prazo e o que ainda falta receber delas. */
  installments: SaleInstallment[]; owedCents: number;
}
/** Devolução de venda. `abatedCents` diminuiu parcelas em aberto. `amountCents` é o dinheiro que voltou ao cliente; o resto do valor virou crédito na troca. */
export interface SaleReturn {
  id: number; saleId: number; exchangeSaleId: number | null; day: string; reason: string; method: Method | null; amountCents: number; valueCents: number; abatedCents: number;
  createdAt: string; voided: boolean; author: string; items: { description: string; quantity: number; valueCents: number; restock: boolean }[];
}
export interface SaleDetail extends Sale { returns: SaleReturn[]; receipts: InstallmentReceipt[]; /** Venda devolvida na troca que gerou esta. */ exchangeOf: number | null }
export interface SaleList { sales: Sale[]; hasMore: boolean }

/** Aparelho usado comprado para revenda. */
export interface UsedDevice {
  id: number; deviceType: string; brand: string; model: string; serial: string; condition: string; accessories: string; day: string;
  buyCents: number; costsCents: number; priceCents: number; sellerId: number; sellerName: string; saleId: number | null; soldCents: number | null; soldDay: string | null; canceled: boolean;
}
export interface UsedCost { id: number; description: string; quantity: number; amountCents: number; partId: number | null; paid: boolean; createdAt: string; author: string }
export interface UsedDetail extends UsedDevice { costs: UsedCost[]; seller: Customer; method: Method | null; author: string }
export const usedName = (d: { deviceType: string; brand: string; model: string; serial: string }) =>
  `${[d.deviceType, d.brand, d.model].filter(Boolean).join(' ')}, usado, série ${d.serial}`;
export interface Service { id: number; name: string; priceCents: number; partId: number | null; partName: string | null; active: boolean }

export const EXPENSE_KINDS = ['parts', 'devices', 'outsourcing', 'bills', 'salaries', 'withdrawal', 'other'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];
/** A compra de usados e o serviço de terceiros são lançados pelas telas deles. */
export const MANUAL_EXPENSE_KINDS = ['parts', 'bills', 'salaries', 'withdrawal', 'other'] as const satisfies readonly ExpenseKind[];
export const EXPENSE_LABEL: Record<ExpenseKind, string> = {
  parts: 'Compra de peças', devices: 'Compra e conserto de usados', outsourcing: 'Pagamento de outras oficinas', bills: 'Aluguel e contas', salaries: 'Salários e comissões', withdrawal: 'Retirada do dono', other: 'Outras despesas',
};
/** Peças e usados entram no lucro pelo custo quando são usados ou vendidos, o serviço de terceiros quando o aparelho volta, e retirada do dono não é custo da loja. */
export const countsAsCost = (kind: ExpenseKind) => kind !== 'parts' && kind !== 'devices' && kind !== 'outsourcing' && kind !== 'withdrawal';
export interface Expense { id: number; day: string; kind: ExpenseKind; description: string; method: Method; amountCents: number; createdAt: string; voided: boolean; author: string }

export interface Report {
  received: { method: Method; cents: number }[]; opened: number; delivered: number; billedCents: number; partsCostCents: number;
  averageDays: number | null; feesCents: number; approved: number; rejected: number; warranties: number;
  technicians: { name: string; delivered: number; billedCents: number; commissionCents: number }[];
  /** Descontado pela maquininha nos cartões do período. */
  cardFeesCents: number;
  sales: number; salesCents: number; salesCostCents: number; expenses: { kind: ExpenseKind; cents: number }[];
  /** Serviço de outras oficinas nos aparelhos que voltaram no período. */ outsourcedCents: number;
  /** Peças do estoque perdidas por defeito, e o que os fornecedores trocaram ou creditaram. */ defectCents: number; recoveredCents: number;
  /** Descontos dados, por pessoa. Já estão fora dos valores acima. */ discounts: { name: string; cents: number }[];
}
/** O que mais rendeu no período e o que está parado no estoque. */
export interface ProfitRow { name: string; quantity: number; billedCents: number; costCents: number }
export interface ProfitReport {
  services: ProfitRow[]; products: ProfitRow[]; brands: ProfitRow[];
  idle: { id: number; name: string; quantity: number; costCents: number; lastOut: string | null }[];
}
export const IDLE_DAYS = 90;
/** Contas do relatório, iguais na tela e na planilha. */
export function reportTotals(r: Report) {
  const expense = (kind: ExpenseKind) => r.expenses.find((x) => x.kind === kind)?.cents ?? 0;
  const sum = (kinds: readonly ExpenseKind[]) => kinds.reduce((n, k) => n + expense(k), 0);
  const received = r.received.reduce((n, x) => n + x.cents, 0);
  return {
    expense, received, balance: received - r.cardFeesCents - sum(EXPENSE_KINDS),
    profit: r.billedCents + r.feesCents + r.salesCents - r.partsCostCents - r.salesCostCents - r.cardFeesCents - r.outsourcedCents - r.defectCents + r.recoveredCents - sum(EXPENSE_KINDS.filter(countsAsCost)),
  };
}

/** Sobre o que a comissão é calculada: tudo o que foi cobrado na ordem ou só os serviços. */
export const COMMISSION_BASES = ['total', 'services'] as const;
export type CommissionBase = (typeof COMMISSION_BASES)[number];
export const COMMISSION_BASE_LABEL: Record<CommissionBase, string> = { total: 'Total da ordem, com as peças', services: 'Só a mão de obra' };

export interface CommissionOrder { id: number; device: string; deliveredAt: string; billedCents: number; commissionCents: number }
export interface CommissionPending { technicianId: number; name: string; orders: CommissionOrder[]; totalCents: number }
/** Comissão fechada até um dia. Sem `method`, foi paga fora do sistema e não entrou no caixa. */
export interface CommissionPayment { id: number; technicianId: number; name: string; until: string; amountCents: number; method: Method | null; day: string; createdAt: string; author: string; voided: boolean; count: number }
export interface CommissionDetail extends CommissionPayment { orders: CommissionOrder[] }
export interface CommissionList { until: string; pending: CommissionPending[]; payments: CommissionPayment[] }

/** Metas do mês. Zero é sem meta. */
export interface Goals { revenueCents: number; profitCents: number; orders: number }
/** No mês corrente, `previous` vai só até o mesmo dia do mês anterior, para a comparação ser justa. */
export interface GoalReport { month: string; running: boolean; to: string; previousTo: string; goals: Goals; current: Goals; previous: Goals }

export const HIT_KINDS = ['order', 'customer', 'estimate', 'sale', 'part', 'used'] as const;
export type HitKind = (typeof HIT_KINDS)[number];
export const HIT_LABEL: Record<HitKind, string> = { order: 'Ordens', customer: 'Clientes', estimate: 'Orçamentos rápidos', sale: 'Vendas', part: 'Peças', used: 'Aparelhos usados' };
export interface SearchHit { kind: HitKind; id: number; title: string; detail: string }

/** Peça que a ordem espera. A previsão e o fornecedor são só da equipe. */
export interface PartWait { description: string; supplier: string; eta: string | null }

/** Ordem encerrada com diferença entre o devido e o pago. `balanceCents` negativo é dinheiro a devolver. */
export interface OpenBalance {
  id: number; token: string; status: Status; deviceType: string; brand: string; model: string;
  customerId: number; customerName: string; customerPhone: string; closedAt: string; balanceCents: number;
  /** Cliente que paga por fatura, e a fatura em que a ordem já entrou. */ billed: boolean; invoiceId: number | null;
}

export interface Bill { id: number; kind: ExpenseKind; description: string; amountCents: number; due: string; monthly: boolean; paidDay: string | null; paidCents: number | null }
export interface BillList { open: Bill[]; paid: Bill[] }
/** Com quantos dias de antecedência a conta aparece no Painel. */
export const BILL_WARNING_DAYS = 3;

export const AUDIT_AREAS = ['money', 'stock', 'settings', 'users', 'customers'] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];
export const AUDIT_LABEL: Record<AuditArea, string> = { money: 'Dinheiro', stock: 'Estoque e preços', settings: 'Ajustes', users: 'Funcionários', customers: 'Clientes' };
export interface AuditList { entries: { id: number; area: AuditArea; message: string; createdAt: string; author: string }[]; hasMore: boolean }

/** Outra ordem do mesmo aparelho, pelo número de série. */
export interface DeviceVisit { id: number; status: Status; deviceType: string; brand: string; model: string; reportedIssue: string; createdAt: string; warrantyUntil: string | null; customerName: string }

export type BackupSource = 'local' | 'copy';
export interface BackupPlace { dir: string; last: string | null; error: string; files: string[] }
export interface BackupStatus extends BackupPlace {
  /** `locked`: arquivos que só abrem com uma senha que este computador não guarda. */
  copy: (BackupPlace & { protected: boolean; locked: string[] }) | null;
}

/** Senha para testar o aparelho: texto ou PIN, ou desenho com os pontos de 1 a 9 na ordem. */
export interface Unlock { kind: 'text' | 'pattern'; value: string }
export interface Signature { stage: PhotoStage; name: string; createdAt: string }

export type PhotoStage = 'in' | 'out';
export const STAGE_LABEL: Record<PhotoStage, string> = { in: 'Entrada', out: 'Saída' };
export const MAX_PHOTOS = 10;
export interface Photo { id: number; stage: PhotoStage; createdAt: string }

export const ROLES = ['admin', 'technician', 'attendant'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrador', technician: 'Técnico', attendant: 'Atendente' };
/** O que cada pessoa pode além do atendimento. Administradores podem tudo. */
export const PERMISSIONS = ['refund', 'discount', 'credit', 'prices', 'stock', 'used', 'cash'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const PERMISSION_LABEL: Record<Permission, string> = {
  refund: 'Devolver dinheiro, estornar e cancelar vendas', discount: 'Dar desconto e vender abaixo do preço', credit: 'Vender a prazo e fechar faturas de empresas', prices: 'Mudar preços, custos e serviços prontos',
  stock: 'Dar entrada, contar e ajustar o estoque', used: 'Comprar aparelhos usados', cash: 'Ver e fechar o caixa, com as despesas',
};
/** Sugestão ao cadastrar. O administrador muda como quiser. */
export const DEFAULT_PERMISSIONS: Record<Role, readonly Permission[]> = { admin: [], technician: ['stock'], attendant: ['discount'] };
export interface User { id: number; name: string; email: string; role: Role; active: boolean; commissionBps: number; permissions: Permission[]; /** Maior desconto que a pessoa pode dar. */ maxDiscountBps: number }
export const can = (user: Pick<User, 'role' | 'permissions'>, permission: Permission) => user.role === 'admin' || user.permissions.includes(permission);
/** Sem a permissão, nenhum. Administradores não têm limite. */
export const discountLimit = (user: Pick<User, 'role' | 'permissions' | 'maxDiscountBps'>) => (user.role === 'admin' ? 10_000 : can(user, 'discount') ? user.maxDiscountBps : 0);
export interface Shop {
  name: string; phone: string; address: string; warrantyDays: number; terms: string; publicUrl: string;
  pixKey: string; pixCity: string; diagnosticFeeCents: number;
  messages: Messages; reviewUrl: string; commissionBase: CommissionBase; debitFeeBps: number; creditFeeBps: number; themeColor: string;
  /** Taxa do crédito de 2 a 12 parcelas. `null` usa a do número de parcelas anterior. */ installmentFees: (number | null)[];
  /** Validade do orçamento e garantia da venda de balcão. Zero desliga. */
  quoteDays: number; saleWarrantyDays: number;
  /** Muda a cada troca da imagem. Vazio: sem logo. */ logo: string; /** Vazio usa o texto do sistema. */ warrantyTerms: string;
  checklists: ChecklistSetup[]; readyTexts: ReadyTexts; sources: string[];
}
export const logoUrl = (shop: Pick<Shop, 'logo'>) => `/api/logo?v=${encodeURIComponent(shop.logo)}`;
/** Acesso por outros aparelhos na rede da loja. `fixed`: definido fora do sistema, pela variável HOST. */
export interface NetworkStatus { enabled: boolean; url: string | null; fixed: boolean }
export interface Session { needsSetup: boolean; user: User | null; shop: Shop; /** Administrador que ainda não gerou o código para o caso de esquecer a senha. */ needsRecovery: boolean }
export interface Customer { id: number; name: string; phone: string; email: string; document: string; notes: string; createdAt: string; /** Como conheceu a loja. */ source: string; /** Dia em que os dados foram apagados a pedido do cliente. */ erasedAt?: string | null; /** Empresa com fatura: dias para o vencimento. */ billingDays?: number | null }
export interface OrderEvent { id: number; message: string; public: boolean; author: string | null; createdAt: string }

export interface OrderSummary {
  id: number; status: Status; deviceType: string; brand: string; model: string;
  customerName: string; customerPhone: string; dueDate: string | null; createdAt: string; totalCents: number; technicianName: string | null; technicianId: number | null;
  /** Último dia em que o cliente pode aprovar pelo link. */
  quoteUntil: string | null;
  /** Onde o aparelho está guardado. */ shelf: string;
}
export interface Agenda { from: string; to: string; team: { id: number; name: string }[]; orders: OrderSummary[]; appointments: Appointment[] }

export type AppointmentKind = 'shop' | 'visit';
export const APPOINTMENT_LABEL: Record<AppointmentKind, string> = { shop: 'Na loja', visit: 'Visita' };
export type AppointmentStatus = 'open' | 'done' | 'missed' | 'canceled';
/** Horário marcado, na loja ou no endereço do cliente. */
export interface Appointment {
  id: number; kind: AppointmentKind; name: string; phone: string; address: string; deviceType: string; model: string; notes: string; day: string; time: string;
  technicianId: number | null; technicianName: string | null; status: AppointmentStatus; orderId: number | null; notifiedAt: string | null; createdAt: string; author: string;
}

/** Quadro das ordens abertas. `since`: quando entrou na situação atual. */
export interface BoardOrder extends OrderSummary { quoteStatus: QuoteStatus; since: string }
export const BOARD: { key: string; label: string; statuses: Status[] }[] = [
  { key: 'received', label: 'Recebidos', statuses: ['received'] }, { key: 'diagnosing', label: 'Em análise', statuses: ['diagnosing'] }, { key: 'awaiting', label: 'Aguardando aprovação', statuses: ['awaiting_approval'] },
  { key: 'answered', label: 'Cliente respondeu', statuses: ['approved', 'rejected'] }, { key: 'waiting_part', label: 'Aguardando peça', statuses: ['waiting_part'] }, { key: 'repairing', label: 'Em conserto', statuses: ['repairing'] }, { key: 'ready', label: 'Prontos', statuses: ['ready'] },
];

export const VERDICTS = ['repairable', 'uneconomical', 'unrepairable'] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_LABEL: Record<Verdict, string> = { repairable: 'O aparelho tem conserto', uneconomical: 'O conserto não compensa', unrepairable: 'O aparelho não tem conserto' };
/** Laudo técnico, para seguro, empresa ou o próprio cliente. */
export interface TechReport { text: string; verdict: Verdict | ''; day: string; author: string }

/** Garantia de conserto ou de venda de balcão. */
export interface WarrantyItem { kind: 'order' | 'sale'; id: number; description: string; customerId: number | null; customerName: string | null; customerPhone: string | null; since: string; until: string }
export const WARRANTY_STATES = ['active', 'soon', 'expired'] as const;
export type WarrantyState = (typeof WARRANTY_STATES)[number];
export interface WarrantyList { items: WarrantyItem[]; counts: Record<WarrantyState, number>; hasMore: boolean }
/** Com quantos dias a garantia aparece como perto do fim, e por quantos as vencidas ainda aparecem. */
export const WARRANTY_SOON_DAYS = 15;
export const WARRANTY_PAST_DAYS = 90;

/** De onde vieram os clientes e quanto cada origem trouxe no período. */
export interface SourceReport { sources: { name: string; customers: number; orders: number; sales: number; billedCents: number }[]; /** Clientes novos sem a resposta. */ unknown: number }
export interface OrderList { orders: OrderSummary[]; hasMore: boolean; counts: Partial<Record<Status, number>> }

/** `since` é a data que põe a ordem no grupo: previsão, envio do orçamento ou quando ficou pronta. */
export interface DashboardOrder extends OrderSummary { token: string; since: string }
export const QUOTE_WAIT_DAYS = 2;
export interface DashboardPart extends Omit<DashboardOrder, 'since'> { since: string | null; partDescription: string; partSupplier: string }
export interface Dashboard {
  /** Aparelhos em outra oficina ou emprestados que já deviam ter voltado. */ outside: { count: number; late: number };
  /** Clientes que esperam uma mensagem hoje. */ queue: number;
  parts: DashboardPart[]; debts: { count: number; cents: number }; forgotten: number;
  /** Contas vencidas ou perto de vencer. Só para administradores. */
  bills: { count: number; cents: number; late: number } | null;
  /** Horários marcados para hoje e os que passaram sem resposta. */ appointments: Appointment[];
  late: DashboardOrder[]; today: DashboardOrder[]; waiting: DashboardOrder[]; ready: DashboardOrder[]; lowParts: Pick<Part, 'id' | 'name' | 'quantity' | 'minQuantity'>[];
}

/** Aparelhos prontos que ninguém buscou. */
export const FORGOTTEN_DAYS = 30;
export interface ForgottenOrder extends DashboardOrder { notices: number; lastNotice: string | null }

/** Alguém que precisa de uma mensagem hoje, sobre uma ordem ou sobre a parcela de uma venda. */
export interface QueueItem {
  kind: MessageKind; since: string; lastNotice: string | null; cents: number;
  /** Só um destes vem preenchido. `loaner` é o aparelho reserva que está com o cliente da ordem. */
  order: (Pick<DashboardOrder, 'id' | 'token' | 'status' | 'deviceType' | 'brand' | 'model' | 'customerName' | 'customerPhone' | 'quoteUntil'> & { loaner?: string }) | null;
  installment: OpenInstallment | null; estimate: Estimate | null; invoice: CompanyInvoice | null; appointment: Appointment | null;
}

/** Peça com defeito a acertar com o fornecedor. */
export const CLAIM_OUTCOMES = ['replaced', 'credited', 'refused'] as const;
export type ClaimOutcome = (typeof CLAIM_OUTCOMES)[number];
export const CLAIM_OUTCOME_LABEL: Record<ClaimOutcome, string> = { replaced: 'Trocou a peça', credited: 'Deu crédito', refused: 'Não aceitou' };
export interface Claim {
  id: number; partId: number; partName: string; supplier: string; supplierPhone: string; quantity: number; /** De cada unidade. */ costCents: number; fromStock: boolean;
  orderId: number | null; saleId: number | null; reason: string; day: string; sentDay: string | null; outcome: ClaimOutcome | null; recoveredCents: number; resolvedDay: string | null; author: string;
}
/** Aparelho de uma ordem que foi para outra oficina. */
export interface Outsourced {
  id: number; orderId: number; device: string; customerName: string; provider: string; providerPhone: string; description: string; costCents: number;
  sentDay: string; due: string | null; returnedDay: string | null; paidDay: string | null; /** `null` com `paidDay`: pago fora do caixa. */ method: Method | null; author: string;
}
/** Aparelho da loja que fica com o cliente durante o conserto. */
export interface Loan {
  id: number; loanerId: number; loanerName: string; serial: string; orderId: number; orderStatus: Status; customerId: number; customerName: string; customerPhone: string;
  day: string; due: string | null; condition: string; accessories: string; returnedDay: string | null; returnedNote: string; signedName: string; signedAt: string | null; author: string;
}
export interface Loaner { id: number; name: string; serial: string; notes: string; active: boolean; loan: Loan | null }
export interface Outside { claims: Claim[]; outsourced: Outsourced[]; loaners: Loaner[]; history: { claims: Claim[]; outsourced: Outsourced[] } }
/** O reserva deve voltar no dia combinado ou quando o conserto acaba. */
export const loanLate = (l: Pick<Loan, 'due' | 'orderStatus' | 'returnedDay'>, today: string) => !l.returnedDay && ((l.due !== null && l.due < today) || l.orderStatus === 'delivered' || l.orderStatus === 'canceled');

/** Preço passado sem abrir ordem. */
export type EstimateStatus = 'open' | 'converted' | 'lost';
export interface Estimate {
  id: number; name: string; phone: string; deviceType: string; brand: string; model: string; issue: string; service: string; priceCents: number; until: string | null;
  status: EstimateStatus; orderId: number | null; lostReason: string; notifiedAt: string | null; createdAt: string; author: string;
}
/** `recent`: últimos 90 dias, para saber quantos voltaram. */
export interface EstimateList { estimates: Estimate[]; recent: { total: number; converted: number; lost: number } }

/** Cobrança de várias ordens de uma empresa. Pagar a fatura lança o pagamento em cada ordem. */
export interface CompanyInvoice {
  id: number; customerId: number; customerName: string; customerPhone: string; until: string; due: string; totalCents: number; openCents: number; count: number; notifiedAt: string | null; createdAt: string; voided: boolean; author: string;
}
export interface CompanyInvoiceDetail extends CompanyInvoice {
  document: string; orders: { id: number; device: string; serial: string; reportedIssue: string; deliveredAt: string; totalCents: number; openCents: number }[];
  payments: { at: string; day: string; method: Method; installments: number; amountCents: number; author: string }[];
}
export interface CompanyAccount { customerId: number; name: string; phone: string; billingDays: number; orders: { id: number; device: string; deliveredAt: string; openCents: number }[]; openCents: number; /** Em andamento na loja. */ running: number }
export interface CompanyList { until: string; accounts: CompanyAccount[]; invoices: CompanyInvoice[] }

export interface ImportEntry { id: number; kind: 'customers' | 'parts'; created: number; updated: number; createdAt: string; undone: boolean; author: string }

/** Dias corridos em cada situação, nas ordens entregues no período. */
export interface StageTime { status: Status; orders: number; averageDays: number; medianDays: number; share: number }
export interface TimeReport {
  delivered: number; /** Da entrada até ficar pronto. */ medianDays: number | null; promiseDays: number | null; stages: StageTime[];
  devices: { name: string; orders: number; medianDays: number; promiseDays: number }[];
  stuck: { id: number; device: string; customerName: string; technicianName: string | null; status: Status; since: string; days: number }[];
}
/** Quantas em cada dez ordens cabem no prazo sugerido. */
export const PROMISE_SHARE = 0.8;
export interface WarrantyReport {
  returns: number; delivered: number; partsCents: number; outsourcedCents: number; billedCents: number; recoveredCents: number;
  technicians: { name: string; returns: number; delivered: number; costCents: number }[]; parts: { name: string; quantity: number; costCents: number }[]; suppliers: { name: string; quantity: number; costCents: number }[];
  orders: { id: number; originalId: number; device: string; technician: string; reportedIssue: string; status: Status; createdAt: string; costCents: number }[];
}

export interface OrderDetail extends Omit<OrderSummary, 'customerName' | 'customerPhone' | 'totalCents' | 'technicianName'> {
  token: string; serial: string; accessories: string; condition: string; reportedIssue: string; diagnosis: string;
  quoteStatus: QuoteStatus; quoteVersion: number; deliveredAt: string | null;
  warrantyOf: number | null; warrantyUntil: string | null; warrantyOrders: number[]; payments: Payment[];
  diagnosticFeeCents: number; checklist: Checklist | null; checklistOut: Checklist | null; reservations: Reservation[];
  discountBps: number; discountCents: number; outsourced: Outsourced[]; loans: Loan[]; claims: Claim[]; /** Fatura da empresa em que a ordem entrou. */ invoiceId: number | null;
  unlock: Unlock | null; signatures: Signature[]; partWait: PartWait | null; report: TechReport | null;
  customer: Customer; items: Item[]; events: OrderEvent[]; photos: Photo[];
}

export interface PublicOrder {
  id: number; status: Status; device: string; reportedIssue: string; diagnosis: string; firstName: string;
  dueDate: string | null; createdAt: string; quoteStatus: QuoteStatus; quoteVersion: number; items: Omit<Item, 'partId'>[];
  discountBps: number; discountCents: number; dueCents: number; paidCents: number; warrantyUntil: string | null;
  diagnosticFeeCents: number; checklist: Checklist | null; checklistOut: Checklist | null; pix: string | null; quoteUntil: string | null;
  photos: Photo[];
  events: Pick<OrderEvent, 'id' | 'message' | 'createdAt'>[];
  shop: Pick<Shop, 'name' | 'phone' | 'address' | 'themeColor' | 'logo'>;
}

import type { Messages } from './messages.ts';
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

export interface Item { kind: 'service' | 'part'; description: string; quantity: number; unitCents: number; partId: number | null }
export const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const totalCents = (items: Pick<Item, 'quantity' | 'unitCents'>[]) =>
  items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0);

export const METHODS = ['cash', 'pix', 'debit', 'credit'] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = { cash: 'Dinheiro', pix: 'Pix', debit: 'Débito', credit: 'Crédito' };
export interface Payment {
  id: number; orderId: number; kind: 'payment' | 'refund'; method: Method; amountCents: number;
  day: string; createdAt: string; voided: boolean; author: string;
}
export const signedCents = (p: Payment) => (p.voided ? 0 : p.kind === 'refund' ? -p.amountCents : p.amountCents);
/** Taxa que a maquininha desconta. Fica gravada em cada recebimento, então mudar o percentual não altera meses anteriores. */
export const cardFee = (shop: Pick<Shop, 'debitFeeBps' | 'creditFeeBps'>, method: Method, cents: number) =>
  Math.round(cents * (method === 'debit' ? shop.debitFeeBps : method === 'credit' ? shop.creditFeeBps : 0) / 10_000);
/** DDD e os 8 últimos números, para reconhecer o mesmo telefone com ou sem +55 e o nono dígito. */
export const phoneKey = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  const local = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
  return local.slice(0, 2) + local.slice(-8);
};
/** Quanto o cliente deve pela ordem. Com o orçamento recusado, só a taxa de diagnóstico; ordem cancelada não é cobrada. */
export const dueCents = (o: { status: Status; quoteStatus: QuoteStatus; diagnosticFeeCents: number }, total: number) =>
  (o.status === 'canceled' ? 0 : o.quoteStatus === 'rejected' ? o.diagnosticFeeCents : total);

/** Código Pix do saldo da ordem, ou null se não há o que pagar ou a loja não tem chave. */
export const orderPix = (shop: PixShop, id: number, cents: number) => shopPix(shop, `OS${String(id).padStart(4, '0')}`, cents);
type PixShop = Pick<Shop, 'name' | 'pixKey' | 'pixCity'>;
export const shopPix = (shop: PixShop, reference: string, cents: number) =>
  (shop.pixKey && cents > 0 ? pixPayload({ key: shop.pixKey, name: shop.name, city: shop.pixCity, cents, reference }) : null);

/** Testes feitos na entrada, na frente do cliente. */
export const CHECKS = ['screen', 'camera', 'sound', 'buttons', 'charging'] as const;
export type Check = (typeof CHECKS)[number];
export const CHECK_LABEL: Record<Check, string> = {
  screen: 'Tela e toque', camera: 'Câmera', sound: 'Som e microfone', buttons: 'Botões', charging: 'Carregamento',
};
export const CHECK_RESULTS = ['ok', 'fail', 'untested'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
export const CHECK_RESULT_LABEL: Record<CheckResult, string> = { ok: 'Funciona', fail: 'Com defeito', untested: 'Não testado' };
export type Checklist = Record<Check, CheckResult>;

export interface Part { id: number; name: string; sku: string; quantity: number; minQuantity: number; costCents: number; priceCents: number; active: boolean; supplier: string }
/** O que falta comprar: peça do estoque ou, com `orderId`, a peça anotada em uma ordem. */
export interface ShoppingItem {
  partId: number | null; orderId: number | null; name: string; sku: string; supplier: string; stock: number | null; suggested: number; costCents: number;
  /** Ordens aprovadas que esperam a peça. */
  orders: number[]; orderedAt: string | null; orderedQuantity: number;
}
export interface ShoppingList { items: ShoppingItem[]; suppliers: { name: string; phone: string }[] }
export interface StockMovement { id: number; orderId: number | null; delta: number; reason: string; createdAt: string; author: string }
export interface CashDay {
  day: string; payments: Payment[]; sales: Sale[]; returns: SaleReturn[]; expenses: Expense[];
  closing: { openingCents: number; expectedCents: number; countedCents: number; note: string; createdAt: string; author: string } | null;
}
/** Soma do dia, já descontadas as despesas. Sem `method`, soma todas as formas. */
export const cashTotals = (d: Pick<CashDay, 'payments' | 'sales' | 'returns' | 'expenses'>, method?: Method) => {
  const pick = <T extends { method: Method; voided: boolean }>(list: T[]) => list.filter((x) => !x.voided && (!method || x.method === method));
  const sold = d.sales.filter((s) => !s.voided).flatMap((s) => s.payments).filter((p) => !method || p.method === method);
  const refunded = d.returns.filter((r) => !r.voided && (!method || r.method === method)).reduce((n, r) => n + r.amountCents, 0);
  const received = pick(d.payments).reduce((n, p) => n + signedCents(p), 0) + sold.reduce((n, p) => n + p.amountCents, 0) - refunded;
  const spent = pick(d.expenses).reduce((n, e) => n + e.amountCents, 0);
  return { received, spent, balance: received - spent };
};

export interface SaleItem { id: number; description: string; quantity: number; unitCents: number; partId: number | null; deviceId: number | null; /** Quantidade já devolvida. */ returned: number }
export interface SalePayment { method: Method; amountCents: number }
export interface Sale {
  id: number; day: string; payments: SalePayment[]; note: string; createdAt: string; voided: boolean; author: string; items: SaleItem[]; totalCents: number;
  customerId: number | null; customerName: string | null; customerPhone: string | null; warrantyUntil: string | null;
  /** Parte paga com produtos devolvidos em uma troca. */
  creditCents: number;
}
/** Devolução de venda. `amountCents` é o dinheiro que voltou ao cliente; o resto do valor virou crédito na troca. */
export interface SaleReturn {
  id: number; saleId: number; exchangeSaleId: number | null; day: string; reason: string; method: Method | null; amountCents: number; valueCents: number;
  createdAt: string; voided: boolean; author: string; items: { description: string; quantity: number; unitCents: number; restock: boolean }[];
}
export interface SaleDetail extends Sale { returns: SaleReturn[]; /** Venda devolvida na troca que gerou esta. */ exchangeOf: number | null }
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

export const EXPENSE_KINDS = ['parts', 'devices', 'bills', 'salaries', 'withdrawal', 'other'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];
/** A compra de usados só é lançada pela tela de Usados, junto com o aparelho. */
export const MANUAL_EXPENSE_KINDS = ['parts', 'bills', 'salaries', 'withdrawal', 'other'] as const satisfies readonly ExpenseKind[];
export const EXPENSE_LABEL: Record<ExpenseKind, string> = {
  parts: 'Compra de peças', devices: 'Compra e conserto de usados', bills: 'Aluguel e contas', salaries: 'Salários e comissões', withdrawal: 'Retirada do dono', other: 'Outras despesas',
};
/** Peças e usados entram no lucro pelo custo quando são usados ou vendidos, e retirada do dono não é custo da loja. */
export const countsAsCost = (kind: ExpenseKind) => kind !== 'parts' && kind !== 'devices' && kind !== 'withdrawal';
export interface Expense { id: number; day: string; kind: ExpenseKind; description: string; method: Method; amountCents: number; createdAt: string; voided: boolean; author: string }

export interface Report {
  received: { method: Method; cents: number }[]; opened: number; delivered: number; billedCents: number; partsCostCents: number;
  averageDays: number | null; feesCents: number; approved: number; rejected: number; warranties: number;
  technicians: { name: string; delivered: number; billedCents: number; commissionCents: number }[];
  /** Descontado pela maquininha nos cartões do período. */
  cardFeesCents: number;
  sales: number; salesCents: number; salesCostCents: number; expenses: { kind: ExpenseKind; cents: number }[];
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
    profit: r.billedCents + r.feesCents + r.salesCents - r.partsCostCents - r.salesCostCents - r.cardFeesCents - sum(EXPENSE_KINDS.filter(countsAsCost)),
  };
}

/** Sobre o que a comissão é calculada: tudo o que foi cobrado na ordem ou só os serviços. */
export const COMMISSION_BASES = ['total', 'services'] as const;
export type CommissionBase = (typeof COMMISSION_BASES)[number];
export const COMMISSION_BASE_LABEL: Record<CommissionBase, string> = { total: 'Total da ordem, com as peças', services: 'Só a mão de obra' };

/** Peça que a ordem espera. A previsão e o fornecedor são só da equipe. */
export interface PartWait { description: string; supplier: string; eta: string | null }

/** Ordem encerrada com diferença entre o devido e o pago. `balanceCents` negativo é dinheiro a devolver. */
export interface OpenBalance {
  id: number; token: string; status: Status; deviceType: string; brand: string; model: string;
  customerId: number; customerName: string; customerPhone: string; closedAt: string; balanceCents: number;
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
export const PERMISSIONS = ['refund', 'discount', 'prices', 'stock', 'used', 'cash'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const PERMISSION_LABEL: Record<Permission, string> = {
  refund: 'Devolver dinheiro, estornar e cancelar vendas', discount: 'Vender abaixo do preço cadastrado', prices: 'Mudar preços, custos e serviços prontos',
  stock: 'Dar entrada, contar e ajustar o estoque', used: 'Comprar aparelhos usados', cash: 'Ver e fechar o caixa, com as despesas',
};
/** Sugestão ao cadastrar. O administrador muda como quiser. */
export const DEFAULT_PERMISSIONS: Record<Role, readonly Permission[]> = { admin: [], technician: ['stock'], attendant: ['discount'] };
export interface User { id: number; name: string; email: string; role: Role; active: boolean; commissionBps: number; permissions: Permission[] }
export const can = (user: Pick<User, 'role' | 'permissions'>, permission: Permission) => user.role === 'admin' || user.permissions.includes(permission);
export interface Shop {
  name: string; phone: string; address: string; warrantyDays: number; terms: string; publicUrl: string;
  pixKey: string; pixCity: string; diagnosticFeeCents: number;
  messages: Messages; reviewUrl: string; commissionBase: CommissionBase; debitFeeBps: number; creditFeeBps: number; themeColor: string;
  /** Validade do orçamento e garantia da venda de balcão. Zero desliga. */
  quoteDays: number; saleWarrantyDays: number;
}
/** Acesso por outros aparelhos na rede da loja. `fixed`: definido fora do sistema, pela variável HOST. */
export interface NetworkStatus { enabled: boolean; url: string | null; fixed: boolean }
export interface Session { needsSetup: boolean; user: User | null; shop: Shop; /** Administrador que ainda não gerou o código para o caso de esquecer a senha. */ needsRecovery: boolean }
export interface Customer { id: number; name: string; phone: string; email: string; document: string; notes: string; createdAt: string }
export interface OrderEvent { id: number; message: string; public: boolean; author: string | null; createdAt: string }

export interface OrderSummary {
  id: number; status: Status; deviceType: string; brand: string; model: string;
  customerName: string; customerPhone: string; dueDate: string | null; createdAt: string; totalCents: number; technicianName: string | null; technicianId: number | null;
  /** Último dia em que o cliente pode aprovar pelo link. */
  quoteUntil: string | null;
}
export interface Agenda { from: string; to: string; team: { id: number; name: string }[]; orders: OrderSummary[] }
export interface OrderList { orders: OrderSummary[]; hasMore: boolean; counts: Partial<Record<Status, number>> }

/** `since` é a data que põe a ordem no grupo: previsão, envio do orçamento ou quando ficou pronta. */
export interface DashboardOrder extends OrderSummary { token: string; since: string }
export const QUOTE_WAIT_DAYS = 2;
export interface DashboardPart extends Omit<DashboardOrder, 'since'> { since: string | null; partDescription: string; partSupplier: string }
export interface Dashboard {
  parts: DashboardPart[]; debts: { count: number; cents: number }; forgotten: number;
  /** Contas vencidas ou perto de vencer. Só para administradores. */
  bills: { count: number; cents: number; late: number } | null;
  late: DashboardOrder[]; today: DashboardOrder[]; waiting: DashboardOrder[]; ready: DashboardOrder[]; lowParts: Pick<Part, 'id' | 'name' | 'quantity' | 'minQuantity'>[];
}

/** Aparelhos prontos que ninguém buscou. */
export const FORGOTTEN_DAYS = 30;
export interface ForgottenOrder extends DashboardOrder { notices: number; lastNotice: string | null }

export interface OrderDetail extends Omit<OrderSummary, 'customerName' | 'customerPhone' | 'totalCents' | 'technicianName'> {
  token: string; serial: string; accessories: string; condition: string; reportedIssue: string; diagnosis: string;
  quoteStatus: QuoteStatus; quoteVersion: number; deliveredAt: string | null;
  warrantyOf: number | null; warrantyUntil: string | null; warrantyOrders: number[]; payments: Payment[];
  diagnosticFeeCents: number; checklist: Checklist | null;
  unlock: Unlock | null; signatures: Signature[]; partWait: PartWait | null;
  customer: Customer; items: Item[]; events: OrderEvent[]; photos: Photo[];
}

export interface PublicOrder {
  id: number; status: Status; device: string; reportedIssue: string; diagnosis: string; firstName: string;
  dueDate: string | null; createdAt: string; quoteStatus: QuoteStatus; quoteVersion: number; items: Omit<Item, 'partId'>[];
  dueCents: number; paidCents: number; warrantyUntil: string | null;
  diagnosticFeeCents: number; checklist: Checklist | null; pix: string | null; quoteUntil: string | null;
  photos: Photo[];
  events: Pick<OrderEvent, 'id' | 'message' | 'createdAt'>[];
  shop: Pick<Shop, 'name' | 'phone' | 'address' | 'themeColor'>;
}

/** Planilha do período para o contador. Lançamentos estornados e cancelados ficam de fora, para as somas baterem. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import {
  countsAsCost, dueCents, type Expense, EXPENSE_KINDS, EXPENSE_LABEL, CASH_MOVEMENT_LABEL, METHOD_LABEL, METHODS, type Method, type QuoteStatus, type Report, reportTotals, type Shop, type User,
} from '../shared/domain.ts';
import { addDays, dayStart, localDay, queries } from './http.ts';
import { periodSchema } from './management.ts';
import { type Cell, type Sheet, workbook } from './xlsx.ts';

const money = (cents: number): Cell => ({ money: cents });
const date = (day: string): Cell => ({ date: day });
const osNumber = (id: number) => String(id).padStart(4, '0');

export function registerExportRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, report: (from: string, to: string) => Report, shop: () => Shop) {
  const { all } = queries(db);

  function summary(from: string, to: string): Sheet {
    const r = report(from, to);
    const t = reportTotals(r);
    const br = (day: string) => day.split('-').reverse().join('/');
    return {
      name: 'Resumo', header: [`${shop().name}, de ${br(from)} a ${br(to)}`, 'Valor'], widths: [48, 16], rows: [
        ['Ordens entregues', money(r.billedCents)], ['Taxas de diagnóstico', money(r.feesCents)], ['Vendas de balcão', money(r.salesCents)],
        ['Custo das peças usadas e vendidas', money(-r.partsCostCents - r.salesCostCents)], ['Taxa da maquininha', money(-r.cardFeesCents)], ['Serviço de outras oficinas', money(-r.outsourcedCents)], ['Peças perdidas por defeito', money(-r.defectCents)], ['Recuperado com fornecedores', money(r.recoveredCents)],
        ...EXPENSE_KINDS.filter(countsAsCost).map((k): Cell[] => [EXPENSE_LABEL[k], money(-t.expense(k))]),
        [t.profit < 0 ? 'Prejuízo' : 'Lucro', money(t.profit)], [],
        ...METHODS.map((m): Cell[] => [`Recebido em ${METHOD_LABEL[m]}`, money(r.received.find((x) => x.method === m)?.cents ?? 0)]),
        ['Total recebido', money(t.received)], ['Taxa da maquininha', money(-r.cardFeesCents)], ['Total de despesas', money(t.balance - t.received + r.cardFeesCents)], ['Saldo', money(t.balance)],
        ...(r.technicians.some((x) => x.commissionCents) ? [[], ...r.technicians.filter((x) => x.commissionCents).map((x): Cell[] => [`Comissão de ${x.name}`, money(x.commissionCents)])] : []),
      ],
    };
  }

  function cash(from: string, to: string): Sheet {
    const payments = all<{ day: string; at: string; id: number; kind: string; method: Method; cents: number; fee: number; customer: string; author: string }>(
      `SELECT p.day, p.created_at at, p.order_id id, p.kind, p.method, p.amount_cents cents, p.fee_cents fee, c.name customer, u.name author
       FROM payments p JOIN orders o ON o.id = p.order_id JOIN customers c ON c.id = o.customer_id JOIN users u ON u.id = p.user_id
       WHERE p.voided_at IS NULL AND p.day BETWEEN ? AND ?`, from, to);
    const sales = all<{ day: string; at: string; id: number; method: Method; cents: number; fee: number; author: string }>(
      `SELECT s.day, s.created_at at, s.id, p.method, p.amount_cents cents, p.fee_cents fee, u.name author
       FROM sales s JOIN sale_payments p ON p.sale_id = s.id JOIN users u ON u.id = s.user_id WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?`, from, to);
    const returns = all<{ day: string; at: string; id: number; method: Method; cents: number; fee: number; author: string }>(
      `SELECT r.day, r.created_at at, r.sale_id id, r.method, r.amount_cents cents, r.fee_cents fee, u.name author
       FROM sale_returns r JOIN users u ON u.id = r.user_id WHERE r.voided_at IS NULL AND r.amount_cents > 0 AND r.day BETWEEN ? AND ?`, from, to);
    const expenses = all<Pick<Expense, 'day' | 'kind' | 'description' | 'method' | 'author'> & { at: string; cents: number }>(
      `SELECT e.day, e.created_at at, e.kind, e.description, e.method, e.amount_cents cents, u.name author
       FROM expenses e JOIN users u ON u.id = e.user_id WHERE e.voided_at IS NULL AND e.day BETWEEN ? AND ?`, from, to);
    const receipts = all<{ day: string; at: string; id: number; number: number; method: Method; cents: number; fee: number; customer: string; author: string }>(
      `SELECT p.day, p.created_at at, i.sale_id id, i.number, p.method, p.amount_cents cents, p.fee_cents fee, c.name customer, u.name author
       FROM installment_payments p JOIN sale_installments i ON i.id = p.installment_id JOIN sales s ON s.id = i.sale_id JOIN customers c ON c.id = s.customer_id JOIN users u ON u.id = p.user_id
       WHERE p.voided_at IS NULL AND p.return_id IS NULL AND p.day BETWEEN ? AND ?`, from, to);
    const row = (day: string, type: string, detail: string, method: Method, received: number | null, spent: number | null, author: string, fee = 0): Cell[] =>
      [date(day), type, detail, METHOD_LABEL[method], received === null ? null : money(received), spent === null ? null : money(spent), fee ? money(fee) : null, author];
    const entries = [
      ...payments.map((p) => ({ ...p, cells: row(p.day, p.kind === 'refund' ? 'Devolução' : 'Pagamento', `Ordem ${osNumber(p.id)}, ${p.customer}`, p.method, p.kind === 'refund' ? null : p.cents, p.kind === 'refund' ? p.cents : null, p.author, p.fee) })),
      ...sales.map((s) => ({ ...s, cells: row(s.day, 'Venda de balcão', `Venda ${s.id}`, s.method, s.cents, null, s.author, s.fee) })),
      ...receipts.map((r) => ({ ...r, cells: row(r.day, 'Parcela recebida', `Venda ${r.id}, parcela ${r.number}, ${r.customer}`, r.method, r.cents, null, r.author, r.fee) })),
      ...returns.map((r) => ({ ...r, cells: row(r.day, 'Devolução', `Venda ${r.id}`, r.method, null, r.cents, r.author, r.fee) })),
      ...expenses.map((e) => ({ ...e, cells: row(e.day, EXPENSE_LABEL[e.kind], e.description, e.method, null, e.cents, e.author) })),
    ].sort((a, b) => (a.day === b.day ? a.at.localeCompare(b.at) : a.day.localeCompare(b.day)));
    return { name: 'Caixa', header: ['Dia', 'Tipo', 'Descrição', 'Forma', 'Entrou', 'Saiu', 'Taxa do cartão', 'Registrado por'], widths: [12, 22, 40, 12, 14, 14, 15, 24], rows: entries.map((e) => e.cells) };
  }

  const sales = (from: string, to: string): Sheet => ({
    name: 'Vendas', header: ['Dia', 'Venda', 'Produto', 'Quantidade', 'Valor unitário', 'Desconto', 'Total', 'Custo', 'Forma'], widths: [12, 9, 40, 12, 15, 14, 14, 14, 12],
    // Devoluções entram com sinal de menos, para a soma ser a mesma do Resumo.
    rows: all<{ day: string; id: number; description: string; quantity: number; unit: number; discount: number; cost: number; methods: string | null }>(
      `SELECT s.day, s.id, i.description, i.quantity, i.unit_cents unit, i.discount_cents discount, i.cost_cents cost, (SELECT group_concat(method) FROM (SELECT method FROM sale_payments WHERE sale_id = s.id UNION ALL SELECT DISTINCT 'later' FROM sale_installments WHERE sale_id = s.id)) methods FROM sales s JOIN sale_items i ON i.sale_id = s.id
       WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ?
       UNION ALL SELECT r.day, r.sale_id, 'Devolvido: ' || i.description, -ri.quantity, i.unit_cents, -ri.discount_cents, i.cost_cents * ri.restock, r.method
       FROM sale_returns r JOIN sale_return_items ri ON ri.return_id = r.id JOIN sale_items i ON i.id = ri.sale_item_id WHERE r.voided_at IS NULL AND r.day BETWEEN ? AND ?
       ORDER BY 1, 2`, from, to, from, to)
      .map((i) => [date(i.day), i.id, i.description, i.quantity, money(i.unit), money(i.discount), money(i.quantity * i.unit - i.discount), money(i.quantity * i.cost), i.methods?.split(',').map((m) => (m === 'later' ? 'A prazo' : METHOD_LABEL[m as Method])).join(' e ') ?? 'Troca']),
  });

  const orders = (from: string, to: string): Sheet => ({
    name: 'Ordens entregues',
    header: ['Ordem', 'Recebida', 'Entregue', 'Cliente', 'CPF ou CNPJ', 'Aparelho', 'Técnico', 'Orçamento', 'Serviços', 'Peças', 'Desconto já tirado', 'Taxa de diagnóstico', 'Total devido', 'Pago', 'Custo das peças', 'Comissão'],
    widths: [9, 12, 12, 28, 20, 28, 20, 12, 14, 14, 18, 19, 14, 14, 16, 14],
    rows: all<{ id: number; createdAt: string; deliveredAt: string; customer: string; document: string; device: string; technician: string | null; quoteStatus: QuoteStatus; fee: number; services: number; parts: number; discount: number; cost: number; paid: number; commission: number }>(
      `SELECT o.id, o.created_at createdAt, o.delivered_at deliveredAt, c.name customer, c.document, trim(o.device_type || ' ' || o.brand || ' ' || o.model) device, t.name technician,
        o.quote_status quoteStatus, o.diagnostic_fee_cents fee, o.commission_cents commission,
        (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id AND kind = 'service') services,
        (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id AND kind = 'part') parts,
        (SELECT COALESCE(SUM(discount_cents), 0) FROM order_lines WHERE order_id = o.id) discount,
        (SELECT COALESCE(SUM(quantity * cost_cents), 0) FROM order_lines WHERE order_id = o.id) cost,
        (SELECT COALESCE(SUM(CASE kind WHEN 'refund' THEN -amount_cents ELSE amount_cents END), 0) FROM payments WHERE order_id = o.id AND voided_at IS NULL) paid
       FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN users t ON t.id = o.technician_id
       WHERE o.status = 'delivered' AND o.delivered_at >= ? AND o.delivered_at < ? ORDER BY o.delivered_at, o.id`, dayStart(from), dayStart(addDays(to, 1)))
      .map((o) => {
        // Recusado: nada do orçamento foi feito, só a taxa é cobrada.
        const refused = o.quoteStatus === 'rejected';
        const amount = (cents: number) => money(refused ? 0 : cents);
        return [osNumber(o.id), date(localDay(new Date(o.createdAt))), date(localDay(new Date(o.deliveredAt))), o.customer, o.document, o.device, o.technician, refused ? 'Recusado' : o.quoteStatus === 'approved' ? 'Aprovado' : 'Sem resposta',
          amount(o.services), amount(o.parts), amount(o.discount), money(refused ? o.fee : 0), money(dueCents({ status: 'delivered', quoteStatus: o.quoteStatus, diagnosticFeeCents: o.fee }, o.services + o.parts)), money(o.paid), amount(o.cost), money(o.commission)];
      }),
  });

  const closings = (from: string, to: string): Sheet => ({
    name: 'Fechamentos', header: ['Dia', 'Troco inicial', 'Esperado', 'Contado', 'Diferença', 'Fechado por', 'Observação'], widths: [12, 14, 14, 14, 14, 24, 40],
    rows: all<{ day: string; opening: number; expected: number; counted: number; note: string; author: string }>(
      `SELECT k.day, k.opening_cents opening, k.expected_cents expected, k.counted_cents counted, k.note, u.name author
       FROM cash_closings k JOIN users u ON u.id = k.user_id WHERE k.day BETWEEN ? AND ? ORDER BY k.day`, from, to)
      .map((k) => [date(k.day), money(k.opening), money(k.expected), money(k.counted), money(k.counted - k.expected), k.author, k.note]),
  });

  /** À parte do Caixa, porque não são receita nem despesa. */
  const drawer = (from: string, to: string): Sheet => ({
    name: 'Sangrias e reforços', header: ['Dia', 'Tipo', 'Motivo', 'Valor', 'Registrado por'], widths: [12, 12, 44, 14, 24],
    rows: all<{ day: string; kind: 'in' | 'out'; reason: string; cents: number; author: string }>(`SELECT m.day, m.kind, m.reason, m.amount_cents cents, u.name author FROM cash_movements m JOIN users u ON u.id = m.user_id
      WHERE m.voided_at IS NULL AND m.day BETWEEN ? AND ? ORDER BY m.day, m.id`, from, to).map((m) => [date(m.day), CASH_MOVEMENT_LABEL[m.kind], m.reason, money(m.kind === 'in' ? m.cents : -m.cents), m.author]),
  });

  api.get('/admin/export', (c) => {
    const { from, to } = periodSchema.parse(c.req.query());
    return c.body(workbook([summary, cash, sales, orders, closings, drawer].map((sheet) => sheet(from, to))), 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="bancada-${from}${to === from ? '' : `-a-${to}`}.xlsx"`,
    });
  });
}

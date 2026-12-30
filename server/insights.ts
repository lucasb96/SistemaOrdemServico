/** Relatórios de tempo de conserto e de custo dos retornos em garantia. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { PROMISE_SHARE, type SourceReport, type StageTime, type Status, STATUSES, type TimeReport, type User, type WarrantyReport } from '../shared/domain.ts';
import { addDays, dayStart, queries } from './http.ts';
import { periodSchema } from './management.ts';

const DAY = 86_400_000;
const device = "trim(o.device_type || ' ' || o.brand || ' ' || o.model)";
/** O valor que cobre esta parte da lista ordenada. */
const quantile = (values: number[], share: number) => { const sorted = values.toSorted((a, b) => a - b); return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)]!; };
const median = (values: number[]) => { const s = values.toSorted((a, b) => a - b); const half = s.length >> 1; return s.length % 2 ? s[half]! : (s[half - 1]! + s[half]!) / 2; };
const promise = (values: number[]) => Math.max(1, Math.ceil(quantile(values, PROMISE_SHARE)));
const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);

export function timeReport(db: DatabaseSync, from: string, to: string): TimeReport {
  const { all } = queries(db);
  const orders = all<{ id: number; type: string; createdAt: string; deliveredAt: string }>(`SELECT id, device_type type, created_at createdAt, delivered_at deliveredAt FROM orders
    WHERE status = 'delivered' AND quote_status <> 'rejected' AND delivered_at >= ? AND delivered_at < ? ORDER BY id`, dayStart(from), dayStart(addDays(to, 1)));
  const spent = new Map<Status, number[]>();
  const untilReady: { type: string; days: number }[] = [];
  for (const o of orders) {
    const stages = all<{ status: Status; at: string }>('SELECT status, at FROM order_stages WHERE order_id = ? ORDER BY at, id', o.id).filter((s) => s.at <= o.deliveredAt);
    const own = new Map<Status, number>();
    for (const [i, s] of stages.entries()) if (s.status !== 'delivered') own.set(s.status, (own.get(s.status) ?? 0) + Math.max(0, Date.parse(stages[i + 1]?.at ?? o.deliveredAt) - Date.parse(s.at)) / DAY);
    for (const [status, days] of own) spent.set(status, [...(spent.get(status) ?? []), days]);
    // Se voltou para a bancada, vale a última vez em que ficou pronto.
    untilReady.push({ type: o.type.trim(), days: Math.max(0, Date.parse(stages.findLast((s) => s.status === 'ready')?.at ?? o.deliveredAt) - Date.parse(o.createdAt)) / DAY });
  }
  const total = sum([...spent.values()].flat());
  const days = untilReady.map((x) => x.days);
  return {
    delivered: orders.length, medianDays: days.length ? median(days) : null, promiseDays: days.length ? promise(days) : null,
    stages: STATUSES.flatMap((status): StageTime[] => { const list = spent.get(status); return list ? [{ status, orders: list.length, averageDays: sum(list) / list.length, medianDays: median(list), share: total ? sum(list) / total : 0 }] : []; }),
    devices: [...Map.groupBy(untilReady, (x) => x.type.toLowerCase()).values()].map((list) => ({ name: list[0]!.type, orders: list.length, medianDays: median(list.map((x) => x.days)), promiseDays: promise(list.map((x) => x.days)) })).sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name)),
    stuck: all<Omit<TimeReport['stuck'][number], 'days'>>(`SELECT o.id, ${device} device, c.name customerName, t.name technicianName, o.status, COALESCE((SELECT MAX(at) FROM order_stages WHERE order_id = o.id), o.created_at) since
      FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN users t ON t.id = o.technician_id WHERE o.status NOT IN ('ready', 'delivered', 'canceled') ORDER BY since, o.id LIMIT 10`)
      .map((o) => ({ ...o, days: Math.floor((Date.now() - Date.parse(o.since)) / DAY) })).filter((o) => o.days >= 1),
  };
}

/** Ordens de garantia abertas no período. O retorno conta para quem fez o conserto original. */
export function warrantyReport(db: DatabaseSync, from: string, to: string): WarrantyReport {
  const { all } = queries(db);
  const range = [dayStart(from), dayStart(addDays(to, 1))] as const;
  const where = "o.warranty_of IS NOT NULL AND o.status <> 'canceled' AND o.created_at >= ? AND o.created_at < ?";
  const rows = all<{ id: number; originalId: number; device: string; technicianId: number | null; technician: string | null; reportedIssue: string; status: Status; createdAt: string; parts: number; outsourced: number; defects: number; billed: number; recovered: number }>(
    `SELECT o.id, o.warranty_of originalId, ${device} device, a.technician_id technicianId, t.name technician, o.reported_issue reportedIssue, o.status, o.created_at createdAt,
      CASE o.quote_status WHEN 'rejected' THEN 0 ELSE (SELECT COALESCE(SUM(quantity * cost_cents), 0) FROM order_lines WHERE order_id = o.id) END parts,
      CASE o.quote_status WHEN 'rejected' THEN 0 ELSE (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id) END billed,
      (SELECT COALESCE(SUM(cost_cents), 0) FROM outsourced WHERE order_id = o.id AND canceled_at IS NULL) outsourced,
      (SELECT COALESCE(SUM(quantity * cost_cents), 0) FROM claims WHERE order_id = o.id AND from_stock = 1 AND canceled_at IS NULL) defects,
      (SELECT COALESCE(SUM(recovered_cents), 0) FROM claims WHERE order_id = o.id AND canceled_at IS NULL) recovered
     FROM orders o JOIN orders a ON a.id = o.warranty_of LEFT JOIN users t ON t.id = a.technician_id WHERE ${where} ORDER BY o.id DESC`, ...range);
  const delivered = all<{ id: number | null; name: string | null; n: number }>(`SELECT o.technician_id id, t.name, COUNT(*) n FROM orders o LEFT JOIN users t ON t.id = o.technician_id
    WHERE o.status = 'delivered' AND o.quote_status <> 'rejected' AND o.warranty_of IS NULL AND o.delivered_at >= ? AND o.delivered_at < ? GROUP BY o.technician_id`, ...range);
  const cost = (r: (typeof rows)[number]) => r.parts + r.outsourced + r.defects;
  const used = (group: string) => all<{ name: string; quantity: number; costCents: number }>(`SELECT name, SUM(quantity) quantity, SUM(quantity * cost) costCents FROM (
      SELECT ${group} name, i.quantity, i.cost_cents cost FROM orders o JOIN order_lines i ON i.order_id = o.id JOIN parts p ON p.id = i.part_id WHERE ${where} AND o.quote_status <> 'rejected'
      UNION ALL SELECT ${group}, k.quantity, k.cost_cents FROM orders o JOIN claims k ON k.order_id = o.id AND k.from_stock = 1 AND k.canceled_at IS NULL JOIN parts p ON p.id = k.part_id WHERE ${where}
    ) GROUP BY name COLLATE NOCASE ORDER BY costCents DESC, name LIMIT 20`, ...range, ...range);
  return {
    returns: rows.length, delivered: sum(delivered.map((d) => d.n)), partsCents: sum(rows.map((r) => r.parts + r.defects)), outsourcedCents: sum(rows.map((r) => r.outsourced)), billedCents: sum(rows.map((r) => r.billed)), recoveredCents: sum(rows.map((r) => r.recovered)),
    technicians: [...Map.groupBy(rows, (r) => r.technicianId)].map(([id, list]) => ({ name: list[0]!.technician ?? 'Sem responsável', returns: list.length, delivered: delivered.find((d) => d.id === id)?.n ?? 0, costCents: sum(list.map(cost)) })).sort((a, b) => b.costCents - a.costCents || b.returns - a.returns),
    parts: used('p.name'), suppliers: used("CASE p.supplier WHEN '' THEN 'Sem fornecedor' ELSE p.supplier END"),
    orders: rows.slice(0, 50).map((r) => ({ id: r.id, originalId: r.originalId, device: r.device, technician: r.technician ?? 'Sem responsável', reportedIssue: r.reportedIssue, status: r.status, createdAt: r.createdAt, costCents: cost(r) })),
  };
}

/** Clientes novos, ordens entregues e vendas do período, pela origem do cliente. */
export function sourceReport(db: DatabaseSync, from: string, to: string): SourceReport {
  const { all } = queries(db);
  const range = [dayStart(from), dayStart(addDays(to, 1))] as const;
  const rows = new Map<string, SourceReport['sources'][number]>();
  const row = (source: string) => { const key = source.toLowerCase(); const found = rows.get(key) ?? { name: source || 'Não informado', customers: 0, orders: 0, sales: 0, billedCents: 0 }; rows.set(key, found); return found; };
  for (const c of all<{ source: string; n: number }>('SELECT source, COUNT(*) n FROM customers WHERE created_at >= ? AND created_at < ? GROUP BY source', ...range)) row(c.source).customers += c.n;
  for (const o of all<{ source: string; n: number; cents: number }>(`SELECT c.source, COUNT(DISTINCT o.id) n, COALESCE(SUM(l.total_cents), 0) cents FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN order_lines l ON l.order_id = o.id
    WHERE o.status = 'delivered' AND o.quote_status <> 'rejected' AND o.delivered_at >= ? AND o.delivered_at < ? GROUP BY c.source`, ...range)) { const r = row(o.source); r.orders += o.n; r.billedCents += o.cents; }
  for (const s of all<{ source: string; n: number; cents: number }>(`SELECT c.source, COUNT(DISTINCT s.id) n, COALESCE(SUM(i.quantity * i.unit_cents - i.discount_cents), 0) cents FROM sales s JOIN customers c ON c.id = s.customer_id JOIN sale_items i ON i.sale_id = s.id
    WHERE s.voided_at IS NULL AND s.day BETWEEN ? AND ? GROUP BY c.source`, from, to)) { const r = row(s.source); r.sales += s.n; r.billedCents += s.cents; }
  // A devolução diminui a origem no dia em que acontece, como no relatório principal.
  for (const b of all<{ source: string; cents: number }>(`SELECT c.source, COALESCE(SUM(ri.quantity * i.unit_cents - ri.discount_cents), 0) cents FROM sale_returns r JOIN sale_return_items ri ON ri.return_id = r.id JOIN sale_items i ON i.id = ri.sale_item_id
    JOIN sales s ON s.id = r.sale_id JOIN customers c ON c.id = s.customer_id WHERE r.voided_at IS NULL AND r.day BETWEEN ? AND ? GROUP BY c.source`, from, to)) row(b.source).billedCents -= b.cents;
  return { sources: [...rows.values()].sort((a, b) => b.billedCents - a.billedCents || b.customers - a.customers || a.name.localeCompare(b.name)), unknown: rows.get('')?.customers ?? 0 };
}

export function registerInsightRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync) {
  api.get('/admin/times', (c) => { const { from, to } = periodSchema.parse(c.req.query()); return c.json(timeReport(db, from, to)); });
  api.get('/admin/warranties', (c) => { const { from, to } = periodSchema.parse(c.req.query()); return c.json(warrantyReport(db, from, to)); });
  api.get('/admin/sources', (c) => { const { from, to } = periodSchema.parse(c.req.query()); return c.json(sourceReport(db, from, to)); });
}

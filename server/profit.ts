/** O que mais rende: serviços, produtos e marcas do período, e peças paradas. */
import type { DatabaseSync } from 'node:sqlite';
import { IDLE_DAYS, type ProfitReport, type ProfitRow } from '../shared/domain.ts';
import { addDays, dayStart, localDay, queries } from './http.ts';

const TOP = 20;
const DELIVERED = "o.status = 'delivered' AND o.quote_status <> 'rejected' AND o.delivered_at >= ? AND o.delivered_at < ?";

export function profitReport(db: DatabaseSync, from: string, to: string): ProfitReport {
  const { all } = queries(db);
  const range = [dayStart(from), dayStart(addDays(to, 1))] as const;
  const best = (rows: ProfitRow[]) => rows.sort((a, b) => (b.billedCents - b.costCents) - (a.billedCents - a.costCents) || a.name.localeCompare(b.name)).slice(0, TOP);
  const services = all<ProfitRow>(`SELECT MIN(trim(i.description)) name, SUM(i.quantity) quantity, SUM(i.total_cents) billedCents, SUM(i.quantity * i.cost_cents) costCents
    FROM orders o JOIN order_lines i ON i.order_id = o.id WHERE ${DELIVERED} AND i.kind = 'service' GROUP BY lower(trim(i.description))`, ...range);
  // Usados à parte: cada um é único, então a lista ficaria só com eles.
  const products = all<ProfitRow>(`SELECT MIN(name) name, SUM(quantity) quantity, SUM(billed) billedCents, SUM(CASE WHEN keeps THEN quantity * cost ELSE 0 END) costCents FROM (
      SELECT i.part_id id, p.name, i.quantity, i.total_cents billed, i.cost_cents cost, 1 keeps FROM orders o JOIN order_lines i ON i.order_id = o.id JOIN parts p ON p.id = i.part_id WHERE ${DELIVERED}
      UNION ALL SELECT COALESCE(i.part_id, 'avulso ' || lower(trim(i.description))), COALESCE(p.name, i.description), i.quantity, i.quantity * i.unit_cents - i.discount_cents, i.cost_cents, 1
        FROM sales s JOIN sale_items i ON i.sale_id = s.id LEFT JOIN parts p ON p.id = i.part_id WHERE s.voided_at IS NULL AND i.device_id IS NULL AND s.day BETWEEN ? AND ?
      UNION ALL SELECT COALESCE(i.part_id, 'avulso ' || lower(trim(i.description))), COALESCE(p.name, i.description), -ri.quantity, ri.discount_cents - ri.quantity * i.unit_cents, i.cost_cents, ri.restock
        FROM sale_returns r JOIN sale_return_items ri ON ri.return_id = r.id JOIN sale_items i ON i.id = ri.sale_item_id LEFT JOIN parts p ON p.id = i.part_id WHERE r.voided_at IS NULL AND i.device_id IS NULL AND r.day BETWEEN ? AND ?
    ) GROUP BY id`, ...range, from, to, from, to);
  const brands = all<ProfitRow>(`SELECT CASE WHEN trim(o.brand) = '' THEN 'Sem marca' ELSE MIN(trim(o.brand)) END name, COUNT(*) quantity,
      COALESCE(SUM((SELECT SUM(total_cents) FROM order_lines WHERE order_id = o.id)), 0) billedCents, COALESCE(SUM((SELECT SUM(quantity * cost_cents) FROM order_lines WHERE order_id = o.id)), 0) costCents
    FROM orders o WHERE ${DELIVERED} GROUP BY lower(trim(o.brand))`, ...range);
  const limit = dayStart(addDays(localDay(), -IDLE_DAYS));
  const idle = all<ProfitReport['idle'][number]>(`SELECT * FROM (SELECT p.id, p.name, p.quantity, p.cost_cents costCents,
      (SELECT MAX(created_at) FROM stock_movements WHERE part_id = p.id AND delta < 0) lastOut, (SELECT MIN(created_at) FROM stock_movements WHERE part_id = p.id) firstMove
    FROM parts p WHERE p.quantity > 0) WHERE COALESCE(lastOut, firstMove) < ? ORDER BY quantity * costCents DESC, name LIMIT 50`, limit).map(({ id, name, quantity, costCents, lastOut }) => ({ id, name, quantity, costCents, lastOut }));
  return { services: best(services), products: best(products), brands: best(brands), idle };
}

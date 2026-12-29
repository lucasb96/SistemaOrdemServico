/** Lista de compras: o que está acabando e o que as ordens aprovadas esperam, por fornecedor. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { Reservation, ShoppingItem, ShoppingList, User } from '../shared/domain.ts';
import { requires } from './access.ts';
import { transaction } from './db.ts';
import { body, fail, now, queries, required, text } from './http.ts';

interface Demand { orderId: number; partId: number; needed: number }

/** O conserto ainda não começou, ou parou à espera de peça: o que falta retirar do estoque. */
const demandOf = (db: DatabaseSync, order: 'o.id' | 'o.quote_decided_at, o.id' = 'o.id') => queries(db).all<Demand>(`SELECT o.id orderId, i.part_id partId, SUM(i.quantity) + COALESCE((SELECT SUM(delta) FROM stock_movements WHERE order_id = o.id AND part_id = i.part_id), 0) needed
    FROM orders o JOIN order_lines i ON i.order_id = o.id WHERE o.quote_status = 'approved' AND o.status NOT IN ('repairing', 'ready', 'delivered', 'canceled') AND i.part_id IS NOT NULL
    GROUP BY o.id, i.part_id HAVING needed > 0 ORDER BY ${order}`);

/** Peças separadas para ordens aprovadas. Quem aprovou antes fica com as que há. */
export function reservations(db: DatabaseSync): (Reservation & { orderId: number })[] {
  const demand = demandOf(db, 'o.quote_decided_at, o.id');
  if (!demand.length) return [];
  const parts = new Map(queries(db).all<{ id: number; name: string; free: number }>('SELECT id, name, quantity free FROM parts').map((p) => [p.id, p]));
  return demand.map((d) => {
    const part = parts.get(d.partId)!;
    const covered = Math.min(d.needed, part.free);
    part.free -= covered;
    return { ...d, name: part.name, covered };
  });
}
/** Impede que a peça de uma ordem aprovada saia por outro caminho. A falta de estoque é tratada em moveStock. */
export function checkFree(db: DatabaseSync, partId: number, quantity: number) {
  const held = reservations(db).filter((r) => r.partId === partId && r.covered > 0);
  const part = queries(db).get<{ name: string; stock: number }>('SELECT name, quantity stock FROM parts WHERE id = ?', partId);
  if (!part || !held.length || part.stock < quantity) return;
  const reserved = held.reduce((n, r) => n + r.covered, 0);
  if (part.stock - reserved < quantity)
    fail(409, `${part.name}: há ${part.stock} em estoque, mas ${reserved === 1 ? '1 está reservada' : `${reserved} estão reservadas`} para ${held.length === 1 ? 'a ordem' : 'as ordens'} ${held.map((r) => String(r.orderId).padStart(4, '0')).join(', ')}.`);
}

export function shoppingList(db: DatabaseSync): ShoppingItem[] {
  const { all } = queries(db);
  const demand = demandOf(db);
  const parts = all<{ id: number; name: string; sku: string; supplier: string; stock: number; min: number; costCents: number; orderedAt: string | null; orderedQuantity: number; active: number }>(
    `SELECT id, name, sku, supplier, quantity stock, min_quantity min, cost_cents costCents, ordered_at orderedAt, ordered_quantity orderedQuantity, active FROM parts ORDER BY name COLLATE NOCASE`)
    .map(({ id, min, active, ...p }): ShoppingItem => {
      const waiting = demand.filter((d) => d.partId === id);
      const needed = waiting.reduce((n, d) => n + d.needed, 0);
      // Peça em uso precisa voltar a ficar acima da quantidade de aviso, já descontadas as ordens.
      const missing = (active ? min + 1 : 0) + needed - p.stock;
      const low = (active && p.stock - needed <= min) || needed > p.stock;
      return { ...p, partId: id, orderId: null, suggested: low ? Math.max(0, missing - p.orderedQuantity) : 0, orders: needed > p.stock ? waiting.map((d) => d.orderId) : [] };
    }).filter((p) => p.suggested > 0 || p.orderedQuantity > 0);
  const listed = new Set(parts.map((p) => p.name.toLowerCase()));
  const notes = all<{ id: number; name: string; supplier: string; orderedAt: string | null }>(
    "SELECT id, part_description name, part_supplier supplier, part_ordered_at orderedAt FROM orders WHERE status = 'waiting_part' AND part_description <> '' ORDER BY id")
    .filter((o) => !listed.has(o.name.toLowerCase()))
    .map((o): ShoppingItem => ({ partId: null, orderId: o.id, name: o.name, sku: '', supplier: o.supplier, stock: null, suggested: o.orderedAt ? 0 : 1, costCents: 0, orders: [o.id], orderedAt: o.orderedAt, orderedQuantity: o.orderedAt ? 1 : 0 }));
  return [...parts, ...notes];
}

export function registerShoppingRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync) {
  const { all, run } = queries(db);
  const reply = (): ShoppingList => ({ items: shoppingList(db), suppliers: all('SELECT name, phone FROM suppliers ORDER BY name') });
  api.get('/shopping', (c) => c.json(reply()));
  /** Marca o que foi pedido. Quantidade zero desmarca. */
  api.post('/shopping/ordered', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({
      parts: z.array(z.object({ id: z.int(), quantity: z.int().min(0).max(99_999) })).max(500).default([]),
      orders: z.array(z.object({ id: z.int(), ordered: z.boolean() })).max(500).default([]),
    }));
    transaction(db, () => {
      for (const p of v.parts) run('UPDATE parts SET ordered_at = CASE WHEN ? > 0 THEN ? END, ordered_quantity = CASE WHEN ? > 0 THEN ordered_quantity + ? ELSE 0 END WHERE id = ?', p.quantity, now(), p.quantity, p.quantity, p.id);
      for (const o of v.orders) run('UPDATE orders SET part_ordered_at = ? WHERE id = ?', o.ordered ? now() : null, o.id);
    });
    return c.json(reply());
  });
  api.get('/suppliers', (c) => c.json(all('SELECT name, phone FROM suppliers ORDER BY name COLLATE NOCASE')));
  api.put('/suppliers', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({ name: required(200), phone: text(30).refine((p) => { const n = p.replace(/\D/g, '').length; return !n || (n >= 10 && n <= 13); }, 'Informe o telefone com DDD.') }));
    run('INSERT INTO suppliers (name, phone) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET phone = excluded.phone', v.name, v.phone);
    return c.json(reply());
  });
}

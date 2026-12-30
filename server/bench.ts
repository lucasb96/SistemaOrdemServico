/** Quadro das ordens, lugar do aparelho na loja, laudo técnico e consulta de garantias. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type BoardOrder, type OrderDetail, plain, type Status, type User, VERDICTS, WARRANTY_PAST_DAYS, WARRANTY_SOON_DAYS, WARRANTY_STATES, type WarrantyItem, type WarrantyList, type WarrantyState } from '../shared/domain.ts';
import { transaction } from './db.ts';
import { addDays, body, fail, idParam, localDay, queries, required, text } from './http.ts';

const PAGE = 100;
interface Deps {
  summary: string; orderRow: (id: number) => { id: number; status: Status; shelf: string; report: unknown }; orderDetail: (id: number) => OrderDetail;
  addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void;
}
export function registerBenchRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { summary, orderRow, orderDetail, addEvent }: Deps) {
  const { all, run } = queries(db);

  api.get('/board', (c) => {
    const mine = c.req.query('mine') === '1' ? c.var.user.id : null;
    return c.json(all<BoardOrder>(`${summary.replace('SELECT ', 'SELECT o.quote_status quoteStatus, COALESCE((SELECT MAX(at) FROM order_stages WHERE order_id = o.id), o.created_at) since, ')}
      WHERE o.status NOT IN ('delivered', 'canceled') AND (? IS NULL OR o.technician_id = ?) ORDER BY o.due_date IS NULL, o.due_date, o.id`, mine, mine));
  });

  /** Lugares já usados, para sugerir ao digitar. */
  api.get('/shelves', (c) => c.json(all<{ shelf: string }>("SELECT shelf FROM orders WHERE shelf <> '' GROUP BY shelf COLLATE NOCASE ORDER BY MAX(id) DESC LIMIT 100").map((r) => r.shelf)));
  api.put('/orders/:id/shelf', async (c) => {
    const { shelf } = await body(c, z.object({ shelf: text(60) }));
    const id = idParam(c);
    transaction(db, () => {
      const o = orderRow(id);
      if (o.status === 'delivered') fail(409, 'O aparelho já foi entregue.');
      if (o.shelf === shelf) return;
      run('UPDATE orders SET shelf = ? WHERE id = ?', shelf, id);
      addEvent(id, c.var.user.id, shelf ? `Guardado em: ${shelf}` : 'Lugar do aparelho apagado', false);
    });
    return c.json(orderDetail(id));
  });

  api.put('/orders/:id/report', async (c) => {
    const v = await body(c, z.object({ text: required(4000), verdict: z.enum(['', ...VERDICTS]).default('') }));
    const id = idParam(c);
    transaction(db, () => {
      const first = !orderRow(id).report;
      run('UPDATE orders SET report_text = ?, report_verdict = ?, report_day = ?, report_user_id = ? WHERE id = ?', v.text, v.verdict, localDay(), c.var.user.id, id);
      addEvent(id, c.var.user.id, first ? 'Laudo técnico feito' : 'Laudo técnico alterado', false);
    });
    return c.json(orderDetail(id));
  });

  api.get('/warranties', (c) => {
    const { state, q, offset } = z.object({ state: z.enum(WARRANTY_STATES).default('active'), q: text(100).default(''), offset: z.coerce.number().int().min(0).default(0) }).parse(c.req.query());
    const today = localDay();
    const rows = all<WarrantyItem>(`SELECT 'order' kind, o.id, trim(o.device_type || ' ' || o.brand || ' ' || o.model) description, c.id customerId, c.name customerName, c.phone customerPhone, o.delivered_at since, o.warranty_until until
        FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status = 'delivered' AND o.warranty_until >= ?
      UNION ALL SELECT 'sale', s.id, (SELECT group_concat(description, ', ') FROM sale_items WHERE sale_id = s.id), c.id, c.name, c.phone, s.created_at, s.warranty_until
        FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.voided_at IS NULL AND s.warranty_until >= ?`, addDays(today, -WARRANTY_PAST_DAYS), addDays(today, -WARRANTY_PAST_DAYS));
    const soon = addDays(today, WARRANTY_SOON_DAYS);
    const term = plain(q);
    const digits = q.replace(/\D/g, '');
    const found = rows.filter((r) => !term || plain(`${r.customerName ?? ''} ${r.description}`).includes(term) || (digits !== '' && Number(digits) === r.id) || (digits.length >= 4 && (r.customerPhone ?? '').replace(/\D/g, '').includes(digits)));
    // As que estão perto do fim também continuam entre as ativas.
    const is: Record<WarrantyState, (r: WarrantyItem) => boolean> = { active: (r) => r.until >= today, soon: (r) => r.until >= today && r.until <= soon, expired: (r) => r.until < today };
    const list = found.filter(is[state]).sort((a, b) => (state === 'expired' ? -1 : 1) * a.until.localeCompare(b.until) || a.id - b.id);
    return c.json({ items: list.slice(offset, offset + PAGE), hasMore: list.length > offset + PAGE, counts: { active: found.filter(is.active).length, soon: found.filter(is.soon).length, expired: found.filter(is.expired).length } } satisfies WarrantyList);
  });
}

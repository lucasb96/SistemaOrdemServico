/** Busca geral: um campo só para ordem, cliente, venda, peça e número de série. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { money, plain, type SearchHit, STATUS_LABEL, type Status, type User } from '../shared/domain.ts';

const EACH = 6;
const number = (id: number) => String(id).padStart(4, '0');
const clean = (column: string, chars: string[]) => chars.reduce((sql, char) => `replace(${sql}, '${char}', '')`, column);
const digitsOf = (column: string) => clean(column, [' ', '-', '(', ')', '+', '.']);
const serialOf = (column: string) => clean(`upper(${column})`, [' ', '-', '.', '/']);

export function search(db: DatabaseSync, term: string): SearchHit[] {
  const q = term.trim().replace(/^#/, '');
  if (!q) return [];
  const digits = q.replace(/\D/g, '');
  const id = /^\d{1,9}$/.test(q) ? Number(q) : 0;
  if (!id && q.length < 2) return [];
  const like = `%${plain(q).replace(/[\\%_]/g, '\\$&')}%`;
  const has = (...columns: string[]) => columns.map((column) => `plain(${column}) LIKE :like ESCAPE '\\'`).join(' OR ');
  const serial = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const values: Record<string, string | number> = { id, like, phone: `%${digits}%`, longPhone: digits.length >= 4 && /^[\d\s()+.-]+$/.test(q) ? 1 : 0, serial: `%${serial}%`, longSerial: serial.length >= 4 ? 1 : 0 };
  const find = <T>(sql: string) => {
    const statement = db.prepare(sql);
    return statement.all(Object.fromEntries(Object.entries(values).filter(([key]) => new RegExp(`:${key}\\b`).test(sql)))) as unknown as T[];
  };
  const phone = `(:longPhone AND ${digitsOf('c.phone')} LIKE :phone)`;
  const device = "trim(o.brand || ' ' || o.model)";
  const hits: SearchHit[] = [
    ...find<{ id: number; device: string; type: string; customer: string; status: Status; serial: string }>(`SELECT o.id, ${device} device, o.device_type type, c.name customer, o.status, o.serial
      FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = :id OR ${has('c.name', device, 'o.device_type')} OR (:longSerial AND ${serialOf('o.serial')} LIKE :serial) OR ${phone}
      ORDER BY o.id = :id DESC, o.status IN ('delivered', 'canceled'), o.id DESC LIMIT ${EACH}`)
      .map((o): SearchHit => ({ kind: 'order', id: o.id, title: `${number(o.id)}, ${o.device || o.type}`, detail: [o.customer, STATUS_LABEL[o.status], o.serial && `série ${o.serial}`].filter(Boolean).join(', ') })),
    ...find<{ id: number; name: string; phone: string }>(`SELECT c.id, c.name, c.phone FROM customers c WHERE c.erased_at IS NULL AND (${has('c.name', 'c.email')} OR ${phone} OR (:longPhone AND ${digitsOf('c.document')} LIKE :phone))
      ORDER BY c.name COLLATE NOCASE LIMIT ${EACH}`).map((c): SearchHit => ({ kind: 'customer', id: c.id, title: c.name, detail: c.phone })),
    ...find<{ id: number; name: string; device: string; service: string; price: number; status: string }>(`SELECT c.id, c.name, trim(c.brand || ' ' || c.model) device, c.service, c.price_cents price, c.status FROM estimates c
      WHERE c.status <> 'converted' AND (${has('c.name', "c.brand || ' ' || c.model")} OR ${phone}) ORDER BY c.status = 'lost', c.id DESC LIMIT ${EACH}`)
      .map((e): SearchHit => ({ kind: 'estimate', id: e.id, title: `${e.name}, ${money(e.price)}`, detail: [e.device, e.service, e.status === 'lost' && 'não quis'].filter(Boolean).join(', ') })),
    ...find<{ id: number; items: string; customer: string | null; total: number; voided: number }>(`SELECT s.id, (SELECT group_concat(description, ', ') FROM sale_items WHERE sale_id = s.id) items, c.name customer,
      (SELECT SUM(quantity * unit_cents - discount_cents) FROM sale_items WHERE sale_id = s.id) total, s.voided_at IS NOT NULL voided FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
      WHERE s.id = :id OR ${has('c.name')} OR ${phone} OR EXISTS (SELECT 1 FROM sale_items WHERE sale_id = s.id AND (${has('description')})) ORDER BY s.id = :id DESC, s.id DESC LIMIT ${EACH}`)
      .map((s): SearchHit => ({ kind: 'sale', id: s.id, title: `Venda ${number(s.id)}, ${money(s.total)}`, detail: [s.customer, s.items, s.voided && 'cancelada'].filter(Boolean).join(', ') })),
    ...find<{ id: number; name: string; sku: string; quantity: number; price: number }>(`SELECT id, name, sku, quantity, price_cents price FROM parts WHERE active = 1 AND (${has('name', 'sku', 'fits')}) ORDER BY name COLLATE NOCASE LIMIT ${EACH}`)
      .map((p): SearchHit => ({ kind: 'part', id: p.id, title: p.name, detail: [`${p.quantity} em estoque`, money(p.price), p.sku].filter(Boolean).join(', ') })),
    ...find<{ id: number; name: string; serial: string; sold: number }>(`SELECT id, trim(brand || ' ' || model) name, serial, sale_id IS NOT NULL sold FROM used_devices
      WHERE canceled_at IS NULL AND (${has("brand || ' ' || model")} OR (:longSerial AND ${serialOf('serial')} LIKE :serial)) ORDER BY sale_id IS NOT NULL, id DESC LIMIT ${EACH}`)
      .map((d): SearchHit => ({ kind: 'used', id: d.id, title: d.name, detail: `${d.sold ? 'Vendido' : 'À venda'}, série ${d.serial}` })),
  ];
  return hits;
}

export function registerSearchRoute(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync) {
  api.get('/search', (c) => c.json(search(db, (c.req.query('q') ?? '').slice(0, 100))));
}

/** Entrada pela nota do fornecedor e contagem de estoque. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { money, type User } from '../shared/domain.ts';
import { requires } from './access.ts';
import type { Audit } from './audit.ts';
import { addBill } from './bills.ts';
import { transaction } from './db.ts';
import { body, cents, fail, now, queries, required, text } from './http.ts';
import { moveStock, receiveStock } from './stock.ts';

/** Com dois cadastros no mesmo código, o leitor não saberia qual escolher. */
export function checkCode(db: DatabaseSync, sku: string, id = 0) {
  const other = sku && queries(db).get<{ name: string }>('SELECT name FROM parts WHERE active = 1 AND id <> ? AND sku = ? COLLATE NOCASE', id, sku);
  if (other) fail(409, `O código ${sku} já está em ${other.name}.`);
}

export function registerInventoryRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, audit: Audit) {
  const { get, run } = queries(db);
  const quantity = z.int('Use um número inteiro.').min(1, 'Quantidade inválida.').max(99_999);

  api.get('/invoices/:key{\\d+}', (c) => c.json(get(
    'SELECT i.created_at createdAt, u.name author FROM invoices i JOIN users u ON u.id = i.user_id WHERE i.key = ?', c.req.param('key')) ?? null));
  api.post('/parts/invoice', async (c) => {
    requires(c, 'stock');
    requires(c, 'prices');
    const v = await body(c, z.object({
      key: z.string().regex(/^(\d{44})?$/), number: text(20), supplier: text(200), updateCosts: z.boolean(),
      items: z.array(z.object({ partId: z.int().nullable(), name: required(200), sku: text(60), quantity, costCents: cents, priceCents: cents })).min(1, 'Escolha pelo menos um produto.').max(500),
      bills: z.array(z.object({ due: z.iso.date('Data inválida.'), amountCents: cents.min(1) })).max(60).default([]),
    }));
    const user = c.var.user;
    if (v.bills.length && user.role !== 'admin') fail(403, 'Só administradores lançam contas a pagar.');
    const label = `Nota ${v.number || 'sem número'}${v.supplier ? `, ${v.supplier}` : ''}`;
    transaction(db, () => {
      if (v.key && get('SELECT 1 FROM invoices WHERE key = ?', v.key)) fail(409, 'Esta nota já entrou no estoque.');
      run('INSERT INTO invoices (key, number, supplier, user_id, created_at) VALUES (?, ?, ?, ?, ?)', v.key || null, v.number, v.supplier, user.id, now());
      for (const item of v.items) {
        let id = item.partId;
        if (id === null) {
          checkCode(db, item.sku);
          id = Number(run('INSERT INTO parts (name, sku, quantity, min_quantity, cost_cents, price_cents) VALUES (?, ?, 0, 1, ?, ?)', item.name, item.sku, item.costCents, item.priceCents).lastInsertRowid);
        } else {
          const part = get<{ name: string; cost: number }>('SELECT name, cost_cents cost FROM parts WHERE id = ?', id) ?? fail(404, 'Peça não encontrada.');
          if (v.updateCosts && part.cost !== item.costCents) {
            run('UPDATE parts SET cost_cents = ? WHERE id = ?', item.costCents, id);
            audit(user.id, 'stock', `${part.name}: Custo: de ${money(part.cost)} para ${money(item.costCents)}, pela ${label}`);
          }
        }
        receiveStock(db, id, user.id, item.quantity, label.slice(0, 200));
        // O último fornecedor é a melhor pista de onde comprar de novo.
        if (v.supplier) run('UPDATE parts SET supplier = ? WHERE id = ?', v.supplier, id);
      }
      for (const [i, bill] of v.bills.entries())
        addBill(db, user.id, { kind: 'parts', description: `${label}${v.bills.length > 1 ? `, parcela ${i + 1} de ${v.bills.length}` : ''}`, amountCents: bill.amountCents, due: bill.due, monthly: false });
      audit(user.id, 'stock', `${label}: ${v.items.length} ${v.items.length === 1 ? 'produto entrou' : 'produtos entraram'} no estoque`);
    });
    return c.json({ ok: true }, 201);
  });

  api.post('/parts/count', async (c) => {
    requires(c, 'stock');
    const v = await body(c, z.object({
      items: z.array(z.object({ partId: z.int(), expected: z.int().min(0), counted: z.int('Use um número inteiro.').min(0).max(99_999) })).min(1, 'Conte pelo menos uma peça.').max(5000),
    }));
    let adjusted = 0;
    transaction(db, () => {
      for (const item of v.items) {
        const part = get<{ name: string; quantity: number }>('SELECT name, quantity FROM parts WHERE id = ?', item.partId) ?? fail(404, 'Peça não encontrada.');
        // Uma venda no meio da contagem mudaria o resultado sem ninguém perceber.
        if (part.quantity !== item.expected) fail(409, `${part.name} teve movimento durante a contagem: eram ${item.expected}, agora são ${part.quantity}. Conte essa peça de novo.`);
        if (item.counted === item.expected) continue;
        moveStock(db, item.partId, c.var.user.id, item.counted - item.expected, 'Contagem de estoque');
        audit(c.var.user.id, 'stock', `${part.name}: contagem mudou a quantidade de ${item.expected} para ${item.counted}`);
        adjusted++;
      }
    });
    return c.json({ adjusted }, 201);
  });
}

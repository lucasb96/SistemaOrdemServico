/** Entrada de clientes e peças que vieram de uma planilha. A leitura do arquivo é feita na tela, em shared/importer.ts. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { phoneKey, plain, type User } from '../shared/domain.ts';
import { type ImportResult, MAX_IMPORT_ROWS } from '../shared/importer.ts';
import type { Audit } from './audit.ts';
import { type Customers, customerSchema } from './customers.ts';
import { transaction } from './db.ts';
import { body, cents, queries, required, text } from './http.ts';
import { moveStock } from './stock.ts';

const line = z.int();
const list = <T extends z.ZodType>(row: T) => z.array(row).min(1, 'A planilha não tem linhas para importar.').max(MAX_IMPORT_ROWS, `Importe até ${MAX_IMPORT_ROWS} linhas por vez.`);
const partSchema = z.object({ name: required(200), sku: text(60), supplier: text(200), quantity: z.int().min(0).max(99_999), minQuantity: z.int().min(0).max(99_999), costCents: cents, priceCents: cents });

export function registerImportRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, customers }: { audit: Audit; customers: Customers }) {
  const { all, run } = queries(db);
  /** Com `check`, faz as contas e não grava, para a pessoa conferir antes. */
  const finish = (result: ImportResult, kind: string, userId: number, check: boolean, write: () => void) => {
    if (!check && result.created + result.updated) transaction(db, () => {
      write();
      audit(userId, kind === 'clientes' ? 'customers' : 'stock', `Planilha de ${kind} importada: ${result.created} novos, ${result.updated} atualizados, ${result.skipped.length} fora`);
    });
    return result;
  };

  api.post('/admin/import/customers', async (c) => {
    const v = await body(c, z.object({ check: z.boolean(), rows: list(z.object({ line, name: z.string(), phone: z.string(), email: z.string(), document: z.string(), notes: z.string() })) }));
    const known = new Map(all<{ name: string; phone: string }>("SELECT name, phone FROM customers WHERE phone <> ''").map((o) => [phoneKey(o.phone), o.name]));
    const result: ImportResult = { created: 0, updated: 0, skipped: [] };
    const fresh: z.infer<typeof customerSchema>[] = [];
    for (const row of v.rows) {
      const parsed = customerSchema.safeParse(row);
      const reason = !parsed.success ? parsed.error.issues[0]!.path[0] === 'name' ? 'Sem nome' : parsed.error.issues[0]!.message
        : known.has(phoneKey(parsed.data.phone)) ? `Telefone já cadastrado, de ${known.get(phoneKey(parsed.data.phone))}` : null;
      if (reason || !parsed.success) { result.skipped.push({ line: row.line, name: row.name, reason: reason! }); continue; }
      known.set(phoneKey(parsed.data.phone), parsed.data.name);
      fresh.push(parsed.data);
      result.created++;
    }
    return c.json(finish(result, 'clientes', c.var.user.id, v.check, () => { for (const customer of fresh) customers.insert(customer); }));
  });

  api.post('/admin/import/parts', async (c) => {
    // `update` muda custo, preço e fornecedor das peças que já existem. A quantidade delas nunca vem da planilha.
    const v = await body(c, z.object({ check: z.boolean(), update: z.boolean(), rows: list(z.object({ line, name: z.string(), sku: z.string(), supplier: z.string(), quantity: z.number(), minQuantity: z.number(), costCents: z.number().nullable(), priceCents: z.number().nullable() })) }));
    const parts = all<{ id: number; name: string; sku: string }>('SELECT id, name, sku FROM parts ORDER BY active, id DESC');
    const bySku = new Map(parts.filter((p) => p.sku).map((p) => [p.sku.toLowerCase(), p.id]));
    const byName = new Map(parts.map((p) => [plain(p.name), p.id]));
    const seen = new Set<string>();
    const result: ImportResult = { created: 0, updated: 0, skipped: [] };
    const writes: (() => void)[] = [];
    const userId = c.var.user.id;
    for (const row of v.rows) {
      const skip = (reason: string) => result.skipped.push({ line: row.line, name: row.name, reason });
      const parsed = partSchema.safeParse({ ...row, costCents: row.costCents ?? 0, priceCents: row.priceCents ?? 0 });
      if (!parsed.success) { const issue = parsed.error.issues[0]!; skip(issue.path[0] === 'name' ? 'Sem nome' : issue.path[0] === 'quantity' || issue.path[0] === 'minQuantity' ? 'Quantidade inválida' : issue.message); continue; }
      const p = parsed.data;
      const keys = [p.sku && `c ${p.sku.toLowerCase()}`, `n ${plain(p.name)}`].filter(Boolean);
      if (keys.some((k) => seen.has(k))) { skip('Repetida na planilha'); continue; }
      const existing = (p.sku && bySku.get(p.sku.toLowerCase())) || byName.get(plain(p.name));
      if (existing) {
        if (!v.update || (row.costCents === null && row.priceCents === null && !p.supplier)) { skip('Já está no estoque'); continue; }
        writes.push(() => run("UPDATE parts SET cost_cents = COALESCE(?, cost_cents), price_cents = COALESCE(?, price_cents), supplier = CASE WHEN ? = '' THEN supplier ELSE ? END WHERE id = ?", row.costCents, row.priceCents, p.supplier, p.supplier, existing));
        result.updated++;
      } else {
        writes.push(() => {
          const id = Number(run('INSERT INTO parts (name, sku, quantity, min_quantity, cost_cents, price_cents, supplier) VALUES (?, ?, 0, ?, ?, ?, ?)', p.name, p.sku, p.minQuantity, p.costCents, p.priceCents, p.supplier).lastInsertRowid);
          if (p.quantity) moveStock(db, id, userId, p.quantity, 'Planilha importada');
        });
        result.created++;
      }
      for (const k of keys) seen.add(k);
    }
    return c.json(finish(result, 'peças', userId, v.check, () => { for (const write of writes) write(); }));
  });
}

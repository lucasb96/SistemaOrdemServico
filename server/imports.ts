/** Entrada de clientes e peças que vieram de uma planilha. A leitura do arquivo é feita na tela, em shared/importer.ts. */
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type ImportEntry, phoneKey, plain, type User } from '../shared/domain.ts';
import { type ImportResult, MAX_IMPORT_ROWS } from '../shared/importer.ts';
import type { Audit } from './audit.ts';
import { type Customers, customerSchema } from './customers.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, now, queries, required, text } from './http.ts';
import { moveStock } from './stock.ts';

const line = z.int();
const list = <T extends z.ZodType>(row: T) => z.array(row).min(1, 'A planilha não tem linhas para importar.').max(MAX_IMPORT_ROWS, `Importe até ${MAX_IMPORT_ROWS} linhas por vez.`);
const partSchema = z.object({ name: required(200), sku: text(60), supplier: text(200), quantity: z.int().min(0).max(99_999), minQuantity: z.int().min(0).max(99_999), costCents: cents, priceCents: cents });

export function registerImportRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, customers }: { audit: Audit; customers: Customers }) {
  const { all, get, run } = queries(db);
  const partState = (id: number) => { const p = get<object>('SELECT name, sku, min_quantity, cost_cents, price_cents, supplier FROM parts WHERE id = ?', id); return p ? JSON.stringify(p) : ''; };
  /** De clientes guarda só um resumo, que diz se o cadastro mudou sem repetir os dados. */
  const customerState = (id: number) => { const c = get<object>('SELECT name, phone, email, document, notes, billing_days FROM customers WHERE id = ?', id); return c ? createHash('sha256').update(JSON.stringify(c)).digest('hex') : ''; };
  /** Com `check`, faz as contas e não grava, para a pessoa conferir antes. */
  const finish = (result: ImportResult, kind: 'clientes' | 'peças', userId: number, check: boolean, write: (track: (id: number, before?: string) => void) => void) => {
    if (!check && result.created + result.updated) transaction(db, () => {
      const state = kind === 'clientes' ? customerState : partState;
      const importId = Number(run('INSERT INTO imports (kind, user_id, created, updated, created_at) VALUES (?, ?, ?, ?, ?)', kind === 'clientes' ? 'customers' : 'parts', userId, result.created, result.updated, now()).lastInsertRowid);
      write((id, before = '') => run('INSERT INTO import_rows (import_id, ref_id, before, after) VALUES (?, ?, ?, ?)', importId, id, before, state(id)));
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
    return c.json(finish(result, 'clientes', c.var.user.id, v.check, (track) => { for (const customer of fresh) track(customers.insert(customer)); }));
  });

  api.post('/admin/import/parts', async (c) => {
    // `update` muda custo, preço e fornecedor das peças que já existem. A quantidade delas nunca vem da planilha.
    const v = await body(c, z.object({ check: z.boolean(), update: z.boolean(), rows: list(z.object({ line, name: z.string(), sku: z.string(), supplier: z.string(), quantity: z.number(), minQuantity: z.number(), costCents: z.number().nullable(), priceCents: z.number().nullable() })) }));
    const parts = all<{ id: number; name: string; sku: string }>('SELECT id, name, sku FROM parts ORDER BY active, id DESC');
    const bySku = new Map(parts.filter((p) => p.sku).map((p) => [p.sku.toLowerCase(), p.id]));
    const byName = new Map(parts.map((p) => [plain(p.name), p.id]));
    const seen = new Set<string>();
    const result: ImportResult = { created: 0, updated: 0, skipped: [] };
    const writes: ((track: (id: number, before?: string) => void) => void)[] = [];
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
        writes.push((track) => { const before = partState(existing); run("UPDATE parts SET cost_cents = COALESCE(?, cost_cents), price_cents = COALESCE(?, price_cents), supplier = CASE WHEN ? = '' THEN supplier ELSE ? END WHERE id = ?", row.costCents, row.priceCents, p.supplier, p.supplier, existing); track(existing, before); });
        result.updated++;
      } else {
        writes.push((track) => {
          const id = Number(run('INSERT INTO parts (name, sku, quantity, min_quantity, cost_cents, price_cents, supplier) VALUES (?, ?, 0, ?, ?, ?, ?)', p.name, p.sku, p.minQuantity, p.costCents, p.priceCents, p.supplier).lastInsertRowid);
          if (p.quantity) moveStock(db, id, userId, p.quantity, 'Planilha importada');
          track(id);
        });
        result.created++;
      }
      for (const k of keys) seen.add(k);
    }
    return c.json(finish(result, 'peças', userId, v.check, (track) => { for (const write of writes) write(track); }));
  });

  api.get('/admin/imports', (c) => c.json(all<ImportEntry>(`SELECT i.id, i.kind, i.created, i.updated, i.created_at createdAt, i.undone_at IS NOT NULL undone, u.name author FROM imports i JOIN users u ON u.id = i.user_id
    WHERE i.kind = ? ORDER BY i.id DESC LIMIT 10`, c.req.query('kind') === 'customers' ? 'customers' : 'parts').map((i) => ({ ...i, undone: Boolean(i.undone) }))));
  /** Tira o que a planilha criou e volta o que ela mudou. O que já foi usado ou alterado depois fica como está. */
  api.post('/admin/imports/:id/undo', (c) => {
    const id = idParam(c);
    return c.json(transaction(db, () => {
      const entry = get<{ kind: 'customers' | 'parts'; undone: string | null }>('SELECT kind, undone_at undone FROM imports WHERE id = ?', id) ?? fail(404, 'Importação não encontrada.');
      if (entry.undone) fail(409, 'Esta importação já foi desfeita.');
      const result = { removed: 0, restored: 0, kept: 0 };
      const uses = entry.kind === 'customers' ? ['orders.customer_id', 'sales.customer_id', 'used_devices.seller_id', 'company_invoices.customer_id'] : ['order_items.part_id', 'sale_items.part_id', 'services.part_id', 'used_costs.part_id', 'claims.part_id'];
      const used = (ref: number) => uses.some((use) => { const [table, column] = use.split('.'); return get(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`, ref); });
      const state = entry.kind === 'customers' ? customerState : partState;
      for (const row of all<{ ref: number; before: string; after: string }>('SELECT ref_id ref, before, after FROM import_rows WHERE import_id = ?', id)) {
        if (state(row.ref) !== row.after) result.kept++;
        else if (row.before) {
          const old = JSON.parse(row.before) as { cost_cents: number; price_cents: number; supplier: string };
          run('UPDATE parts SET cost_cents = ?, price_cents = ?, supplier = ? WHERE id = ?', old.cost_cents, old.price_cents, old.supplier, row.ref);
          result.restored++;
        } else if (used(row.ref) || (entry.kind === 'parts' && get("SELECT 1 FROM stock_movements WHERE part_id = ? AND reason <> 'Planilha importada'", row.ref))) result.kept++;
        else {
          if (entry.kind === 'parts') run('DELETE FROM stock_movements WHERE part_id = ?', row.ref);
          run(`DELETE FROM ${entry.kind} WHERE id = ?`, row.ref);
          result.removed++;
        }
      }
      run('UPDATE imports SET undone_at = ? WHERE id = ?', now(), id);
      run('DELETE FROM import_rows WHERE import_id = ?', id);
      audit(c.var.user.id, entry.kind === 'customers' ? 'customers' : 'stock', `Importação de ${entry.kind === 'customers' ? 'clientes' : 'peças'} desfeita: ${result.removed} retirados, ${result.restored} com o valor anterior, ${result.kept} mantidos`);
      return result;
    }));
  });
}

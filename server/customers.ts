/** Cadastro de clientes, usado pelas ordens, pelas vendas e pela compra de usados. */
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { phoneOwners } from './followup.ts';
import { fail, now, queries, required, text } from './http.ts';

export const email = z.string().trim().toLowerCase().max(200).pipe(z.email('E-mail inválido.'));
export const customerSchema = z.object({
  name: required(120),
  phone: text(30).refine((v) => { const n = v.replace(/\D/g, '').length; return n >= 10 && n <= 13; }, 'Informe o telefone com DDD.'),
  email: z.union([z.literal(''), email]).default(''),
  document: text(30).default(''),
  notes: text(1000).default(''),
  source: text(60).default(''),
});
/** Um cliente do cadastro ou um novo. */
export const customerChoice = { customerId: z.int().optional(), customer: customerSchema.optional(), samePhone: z.boolean().default(false) };
export interface CustomerChoice { customerId?: number | undefined; customer?: z.infer<typeof customerSchema> | undefined; samePhone: boolean }

export function createCustomers(db: DatabaseSync) {
  const { get, run } = queries(db);
  /** Número do novo cadastro. */
  const insert = (v: z.infer<typeof customerSchema>) =>
    Number(run('INSERT INTO customers (name, phone, email, document, notes, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      v.name, v.phone, v.email, v.document, v.notes, v.source, now()).lastInsertRowid);
  const checkPhone = (phone: string) => {
    const [owner] = phoneOwners(db, phone);
    if (owner) fail(409, `Este telefone já está no cadastro de ${owner.name}. Escolha o cadastro ou confirme que é outra pessoa.`);
  };
  return {
    insert, checkPhone,
    /** Número do cliente escolhido, cadastrando-o se for novo, ou null se nenhum foi informado. */
    resolve(v: CustomerChoice): number | null {
      if (v.customer) {
        if (!v.samePhone) checkPhone(v.customer.phone);
        return insert(v.customer);
      }
      if (v.customerId === undefined) return null;
      if (!get('SELECT 1 FROM customers WHERE id = ? AND erased_at IS NULL', v.customerId)) fail(400, 'Cliente não encontrado.');
      return v.customerId;
    },
  };
}
export type Customers = ReturnType<typeof createCustomers>;

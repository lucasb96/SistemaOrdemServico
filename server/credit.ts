/** Vendas a prazo: parcelas, recebimentos e cobrança. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { cardFee, type InstallmentReceipt, MAX_CARD_INSTALLMENTS, METHODS, money, type OpenInstallment, type SaleDetail, type SaleInstallment, type Shop, type User } from '../shared/domain.ts';
import { requires } from './access.ts';
import type { Audit } from './audit.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries } from './http.ts';
import { isDayClosed } from './sales.ts';

const PAID = '(SELECT COALESCE(SUM(amount_cents), 0) FROM installment_payments WHERE installment_id = i.id AND voided_at IS NULL)';
const br = (day: string) => day.split('-').reverse().join('/');
export const cardInstallments = z.int().min(1).max(MAX_CARD_INSTALLMENTS).default(1);

export const installmentsOf = (db: DatabaseSync, saleId: number) => queries(db).all<SaleInstallment>(
  `SELECT i.id, i.number, i.due, i.amount_cents amountCents, ${PAID} paidCents,
    (SELECT COALESCE(SUM(amount_cents), 0) FROM installment_payments WHERE installment_id = i.id AND voided_at IS NULL AND return_id IS NOT NULL) abatedCents
   FROM sale_installments i WHERE i.sale_id = ? ORDER BY i.number`, saleId);
export const owedOf = (list: SaleInstallment[]) => list.reduce((n, i) => n + i.amountCents - i.paidCents, 0);

/** Dinheiro que entrou por parcelas. O abatimento de uma devolução não aparece aqui. */
export const receiptsOf = (db: DatabaseSync, where: string, arg: string | number) => queries(db).all<InstallmentReceipt>(
  `SELECT p.id, p.installment_id installmentId, i.sale_id saleId, i.number, p.method, p.installments, p.amount_cents amountCents, p.day, p.created_at createdAt, p.voided_at IS NOT NULL voided,
    u.name author, c.name customerName FROM installment_payments p JOIN sale_installments i ON i.id = p.installment_id JOIN sales s ON s.id = i.sale_id
    JOIN customers c ON c.id = s.customer_id JOIN users u ON u.id = p.user_id WHERE p.return_id IS NULL AND ${where} ORDER BY p.id`, arg).map((p) => ({ ...p, voided: Boolean(p.voided) }));

export const openInstallments = (db: DatabaseSync) => queries(db).all<OpenInstallment>(
  `SELECT * FROM (SELECT i.id, i.sale_id saleId, i.number, (SELECT COUNT(*) FROM sale_installments WHERE sale_id = i.sale_id) count, i.due, i.amount_cents - ${PAID} openCents,
    c.id customerId, c.name customerName, c.phone customerPhone, (SELECT MAX(created_at) FROM sale_notices WHERE sale_id = i.sale_id) lastNotice
   FROM sale_installments i JOIN sales s ON s.id = i.sale_id JOIN customers c ON c.id = s.customer_id WHERE s.voided_at IS NULL) WHERE openCents > 0 ORDER BY due, saleId, number`);

/** Uma devolução diminui primeiro o que o cliente ainda deve, da última parcela para a primeira. Devolve quanto foi abatido. */
export function abateInstallments(db: DatabaseSync, saleId: number, returnId: number, value: number, userId: number) {
  let left = value;
  for (const i of installmentsOf(db, saleId).reverse()) {
    const amount = Math.min(left, i.amountCents - i.paidCents);
    if (amount <= 0) continue;
    queries(db).run("INSERT INTO installment_payments (installment_id, user_id, method, amount_cents, day, return_id, created_at) VALUES (?, ?, '', ?, ?, ?, ?)", i.id, userId, amount, localDay(), returnId, now());
    left -= amount;
  }
  return value - left;
}

export function registerCreditRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, shop, detail }: { audit: Audit; shop: () => Shop; detail: (id: number) => SaleDetail }) {
  const { run } = queries(db);
  const find = (saleId: number, id: number) => {
    const sale = detail(saleId);
    if (sale.voided) fail(409, 'Esta venda foi cancelada.');
    return { sale, item: sale.installments.find((i) => i.id === id) ?? fail(404, 'Parcela não encontrada.') };
  };

  api.get('/installments', (c) => c.json(openInstallments(db)));
  api.post('/sales/:id/installments/:item/payments', async (c) => {
    const v = await body(c, z.object({ method: z.enum(METHODS), installments: cardInstallments, amountCents: cents.min(1, 'Informe um valor maior que zero.') }));
    const id = idParam(c);
    transaction(db, () => {
      const { item } = find(id, idParam(c, 'item'));
      const today = localDay();
      if (isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      const open = item.amountCents - item.paidCents;
      if (v.amountCents > open) fail(409, open ? `O valor passa do que falta nesta parcela, que é ${money(open)}.` : 'Esta parcela já foi paga.');
      const installments = v.method === 'credit' ? v.installments : 1;
      run('INSERT INTO installment_payments (installment_id, user_id, method, installments, amount_cents, fee_cents, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        item.id, c.var.user.id, v.method, installments, v.amountCents, cardFee(shop(), v.method, v.amountCents, installments), today, now());
    });
    return c.json(detail(id), 201);
  });
  api.post('/sales/:id/receipts/:receipt/void', (c) => {
    requires(c, 'refund');
    const id = idParam(c);
    transaction(db, () => {
      const receipt = receiptsOf(db, 'p.id = ?', idParam(c, 'receipt'))[0];
      if (!receipt || receipt.saleId !== id) return fail(404, 'Recebimento não encontrado.');
      if (receipt.voided) fail(409, 'Este recebimento já foi estornado.');
      if (receipt.day !== localDay() || isDayClosed(db, receipt.day)) fail(409, 'Só dá para estornar no mesmo dia, com o caixa aberto.');
      run('UPDATE installment_payments SET voided_at = ? WHERE id = ?', now(), receipt.id);
      audit(c.var.user.id, 'money', `Parcela ${receipt.number} da venda ${id}: recebimento de ${money(receipt.amountCents)} estornado`);
    });
    return c.json(detail(id));
  });
  /** Combinar outro vencimento com o cliente. */
  api.put('/sales/:id/installments/:item', async (c) => {
    requires(c, 'credit');
    const { due } = await body(c, z.object({ due: z.iso.date('Data inválida.') }));
    const id = idParam(c);
    transaction(db, () => {
      const { item } = find(id, idParam(c, 'item'));
      if (item.paidCents >= item.amountCents) fail(409, 'Esta parcela já foi paga.');
      if (item.due === due) return;
      run('UPDATE sale_installments SET due = ? WHERE id = ?', due, item.id);
      audit(c.var.user.id, 'money', `Parcela ${item.number} da venda ${id}: vencimento de ${br(item.due)} para ${br(due)}`);
    });
    return c.json(detail(id));
  });
  api.post('/sales/:id/notices', (c) => {
    const id = idParam(c);
    detail(id);
    run("INSERT INTO sale_notices (sale_id, kind, user_id, created_at) VALUES (?, 'installment', ?, ?)", id, c.var.user.id, now());
    return c.json({ ok: true }, 201);
  });
}

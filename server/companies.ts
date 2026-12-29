/** Empresas que pagam várias ordens em uma fatura. O dinheiro continua lançado em cada ordem, então caixa e relatórios não mudam. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { cardFee, type CompanyAccount, type CompanyInvoice, type CompanyInvoiceDetail, type CompanyList, METHODS, methodText, money, type OpenBalance, type Shop, type User } from '../shared/domain.ts';
import { requires } from './access.ts';
import type { Audit } from './audit.ts';
import { cardInstallments } from './credit.ts';
import { transaction } from './db.ts';
import { body, cents, fail, idParam, localDay, now, queries } from './http.ts';
import { openBalances } from './management.ts';
import { isDayClosed } from './sales.ts';

const br = (day: string) => day.split('-').reverse().join('/');
const number = (id: number) => String(id).padStart(4, '0');
const day = z.iso.date('Data inválida.');
const name = (o: Pick<OpenBalance, 'deviceType' | 'brand' | 'model'>) => [o.deviceType, o.brand, o.model].filter(Boolean).join(' ');

export function invoicesOf(db: DatabaseSync, balances: OpenBalance[], where: string, ...args: (string | number)[]): CompanyInvoice[] {
  return queries(db).all<Omit<CompanyInvoice, 'openCents'>>(`SELECT f.id, f.customer_id customerId, c.name customerName, c.phone customerPhone, f.until_day until, f.due, f.total_cents totalCents,
      (SELECT COUNT(*) FROM orders WHERE company_invoice_id = f.id) count, f.notified_at notifiedAt, f.created_at createdAt, f.voided_at IS NOT NULL voided, u.name author
    FROM company_invoices f JOIN customers c ON c.id = f.customer_id JOIN users u ON u.id = f.user_id WHERE ${where}`, ...args)
    .map((f) => ({ ...f, voided: Boolean(f.voided), openCents: balances.filter((o) => o.invoiceId === f.id && o.balanceCents > 0).reduce((n, o) => n + o.balanceCents, 0) }));
}

export function registerCompanyRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, shop, addEvent }: { audit: Audit; shop: () => Shop; addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void }) {
  const { all, get, run } = queries(db);
  /** Entregues com saldo, fora de qualquer fatura. */
  const pending = (balances: OpenBalance[], customerId: number, until: string) =>
    balances.filter((o) => o.customerId === customerId && o.status === 'delivered' && o.invoiceId === null && o.balanceCents > 0 && localDay(new Date(o.closedAt)) <= until);
  const list = (until: string): CompanyList => {
    const balances = openBalances(db);
    return {
      until,
      accounts: all<{ customerId: number; name: string; phone: string; billingDays: number; running: number }>(`SELECT c.id customerId, c.name, c.phone, c.billing_days billingDays,
          (SELECT COUNT(*) FROM orders WHERE customer_id = c.id AND status NOT IN ('delivered', 'canceled')) running FROM customers c WHERE c.billing_days IS NOT NULL ORDER BY c.name COLLATE NOCASE`).map((c): CompanyAccount => {
        const orders = pending(balances, c.customerId, until).map((o) => ({ id: o.id, device: name(o), deliveredAt: o.closedAt, openCents: o.balanceCents }));
        return { ...c, orders, openCents: orders.reduce((n, o) => n + o.openCents, 0) };
      }),
      invoices: invoicesOf(db, balances, 'f.voided_at IS NULL ORDER BY f.id DESC LIMIT 200').sort((a, b) => Number(b.openCents > 0) - Number(a.openCents > 0) || (a.openCents ? a.due.localeCompare(b.due) : b.id - a.id)),
    };
  };
  const detail = (id: number): CompanyInvoiceDetail => {
    const balances = openBalances(db);
    const invoice = invoicesOf(db, balances, 'f.id = ?', id)[0] ?? fail(404, 'Fatura não encontrada.');
    return {
      ...invoice, document: get<{ document: string }>('SELECT document FROM customers WHERE id = ?', invoice.customerId)!.document,
      orders: all<Omit<CompanyInvoiceDetail['orders'][number], 'openCents'>>(`SELECT o.id, trim(o.device_type || ' ' || o.brand || ' ' || o.model) device, o.serial, o.reported_issue reportedIssue, o.delivered_at deliveredAt,
          CASE o.quote_status WHEN 'rejected' THEN o.diagnostic_fee_cents ELSE (SELECT COALESCE(SUM(total_cents), 0) FROM order_lines WHERE order_id = o.id) END totalCents
        FROM orders o WHERE o.company_invoice_id = ? ORDER BY o.delivered_at, o.id`, id).map((o) => ({ ...o, openCents: Math.max(0, balances.find((b) => b.id === o.id)?.balanceCents ?? 0) })),
      payments: all(`SELECT p.created_at at, p.day, p.method, p.installments, SUM(p.amount_cents) amountCents, u.name author FROM payments p JOIN users u ON u.id = p.user_id
        WHERE p.company_invoice_id = ? AND p.voided_at IS NULL GROUP BY p.created_at ORDER BY p.created_at`, id),
    };
  };
  const active = (id: number) => { const f = detail(id); return f.voided ? fail(409, 'Esta fatura foi cancelada.') : f; };

  api.get('/companies', (c) => c.json(list(day.parse(c.req.query('until') ?? localDay()))));
  /** Vazio volta o cliente ao normal: cada ordem é cobrada na entrega. */
  api.put('/customers/:id/billing', async (c) => {
    requires(c, 'credit');
    const { days } = await body(c, z.object({ days: z.int().min(0, 'Use de 0 a 90 dias.').max(90, 'Use de 0 a 90 dias.').nullable() }));
    const id = idParam(c);
    const before = get<{ name: string; days: number | null }>('SELECT name, billing_days days FROM customers WHERE id = ? AND erased_at IS NULL', id) ?? fail(404, 'Cliente não encontrado.');
    if (before.days !== days) {
      run('UPDATE customers SET billing_days = ? WHERE id = ?', days, id);
      audit(c.var.user.id, 'customers', `${before.name}: ${days === null ? 'deixou de pagar por fatura' : `paga por fatura, com vencimento em ${days} dias`}`);
    }
    return c.json({ ok: true });
  });
  api.post('/companies/:id/invoices', async (c) => {
    requires(c, 'credit');
    // `totalCents` é o valor que estava na tela, como no pagamento de comissões.
    const v = await body(c, z.object({ until: day, due: day, totalCents: cents }));
    const customerId = idParam(c);
    const id = transaction(db, () => {
      if (!get('SELECT 1 FROM customers WHERE id = ? AND billing_days IS NOT NULL', customerId)) fail(409, 'Este cliente não paga por fatura.');
      if (v.due < localDay()) fail(400, 'O vencimento precisa ser hoje ou depois.');
      const orders = pending(openBalances(db), customerId, v.until);
      const total = orders.reduce((n, o) => n + o.balanceCents, 0);
      if (!total) fail(409, 'Não há ordens entregues para faturar até este dia.');
      if (total !== v.totalCents) fail(409, `O valor mudou para ${money(total)}. Confira antes de fechar.`);
      const created = Number(run('INSERT INTO company_invoices (customer_id, user_id, until_day, due, total_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)', customerId, c.var.user.id, v.until, v.due, total, now()).lastInsertRowid);
      for (const o of orders) { run('UPDATE orders SET company_invoice_id = ? WHERE id = ?', created, o.id); addEvent(o.id, c.var.user.id, `Incluída na fatura ${number(created)}`, false); }
      audit(c.var.user.id, 'money', `Fatura ${number(created)} de ${orders[0]!.customerName} fechada: ${money(total)}, vence em ${br(v.due)}`);
      return created;
    });
    return c.json({ id }, 201);
  });
  api.get('/company-invoices/:id', (c) => c.json(detail(idParam(c))));
  api.put('/company-invoices/:id', async (c) => {
    requires(c, 'credit');
    const { due } = await body(c, z.object({ due: day }));
    const f = active(idParam(c));
    if (f.due !== due) { run('UPDATE company_invoices SET due = ? WHERE id = ?', due, f.id); audit(c.var.user.id, 'money', `Fatura ${number(f.id)}: vencimento de ${br(f.due)} para ${br(due)}`); }
    return c.json(detail(f.id));
  });
  /** Quita primeiro a ordem mais antiga. */
  api.post('/company-invoices/:id/payments', async (c) => {
    const v = await body(c, z.object({ method: z.enum(METHODS), installments: cardInstallments, amountCents: cents.min(1, 'Informe um valor maior que zero.') }));
    const id = idParam(c);
    transaction(db, () => {
      const f = active(id);
      const today = localDay();
      if (isDayClosed(db, today)) fail(409, 'O caixa de hoje já foi fechado. Um administrador pode reabri-lo.');
      if (v.amountCents > f.openCents) fail(409, f.openCents ? `O valor passa do que falta na fatura, que é ${money(f.openCents)}.` : 'Esta fatura já foi paga.');
      const installments = v.method === 'credit' ? v.installments : 1;
      const at = now();
      let left = v.amountCents;
      for (const o of f.orders) {
        const amount = Math.min(left, o.openCents);
        if (!amount) continue;
        run("INSERT INTO payments (order_id, user_id, kind, method, installments, amount_cents, fee_cents, day, created_at, company_invoice_id) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, ?, ?)",
          o.id, c.var.user.id, v.method, installments, amount, cardFee(shop(), v.method, amount, installments), today, at, id);
        addEvent(o.id, c.var.user.id, `Pagamento de ${money(amount)}, ${methodText({ method: v.method, installments })}, pela fatura ${number(id)}`, false);
        left -= amount;
      }
    });
    return c.json(detail(id), 201);
  });
  api.post('/company-invoices/:id/payments/void', async (c) => {
    requires(c, 'refund');
    const { at } = await body(c, z.object({ at: z.string().min(1).max(40) }));
    const id = idParam(c);
    transaction(db, () => {
      const p = active(id).payments.find((x) => x.at === at) ?? fail(404, 'Pagamento não encontrado.');
      if (p.day !== localDay() || isDayClosed(db, p.day)) fail(409, 'Só dá para estornar no mesmo dia, com o caixa aberto.');
      run('UPDATE payments SET voided_at = ? WHERE company_invoice_id = ? AND created_at = ? AND voided_at IS NULL', now(), id, at);
      audit(c.var.user.id, 'money', `Fatura ${number(id)}: pagamento de ${money(p.amountCents)} estornado`);
    });
    return c.json(detail(id));
  });
  api.post('/company-invoices/:id/void', (c) => {
    requires(c, 'credit');
    const id = idParam(c);
    transaction(db, () => {
      const f = active(id);
      if (f.payments.length) fail(409, 'Esta fatura já tem pagamento. Estorne antes de cancelar.');
      run('UPDATE orders SET company_invoice_id = NULL WHERE company_invoice_id = ?', id);
      run('UPDATE company_invoices SET voided_at = ? WHERE id = ?', now(), id);
      audit(c.var.user.id, 'money', `Fatura ${number(id)} de ${f.customerName} cancelada: ${money(f.totalCents)}`);
    });
    return c.json({ ok: true });
  });
  api.post('/company-invoices/:id/notices', (c) => {
    const f = active(idParam(c));
    run('UPDATE company_invoices SET notified_at = ? WHERE id = ?', now(), f.id);
    return c.json(detail(f.id), 201);
  });
}

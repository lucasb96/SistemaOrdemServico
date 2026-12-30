/** Pedidos do cliente sobre os próprios dados (LGPD): entregar uma cópia ou apagar. Os valores continuam nos relatórios. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { APPOINTMENT_LABEL, type Customer, METHOD_LABEL, type Method, type OrderDetail, orderTotal, phoneKey, STATUS_LABEL, type User, VERDICT_LABEL } from '../shared/domain.ts';
import { appointmentsOf } from './appointments.ts';
import type { Audit } from './audit.ts';
import { newToken } from './auth.ts';
import { openInstallments } from './credit.ts';
import { transaction } from './db.ts';
import { estimatesOf } from './estimates.ts';
import { fail, idParam, localDay, now, queries } from './http.ts';
import { openBalances } from './management.ts';
import { loansOf } from './outside.ts';
import { readSales } from './sales.ts';
import { type Cell, workbook, zip } from './xlsx.ts';

const number = (id: number) => String(id).padStart(4, '0');
const date = (iso: string | null): Cell => (iso ? { date: iso.length === 10 ? iso : localDay(new Date(iso)) } : null);
export const ERASED = 'Cliente removido';

export function registerPrivacyRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { audit, orderDetail }: { audit: Audit; orderDetail: (id: number) => OrderDetail }) {
  const { all, get, run } = queries(db);
  const find = (id: number) => {
    const customer = get<Customer>('SELECT id, name, phone, email, document, notes, source, created_at createdAt, erased_at erasedAt FROM customers WHERE id = ?', id) ?? fail(404, 'Cliente não encontrado.');
    return customer.erasedAt ? fail(409, 'Os dados deste cliente já foram apagados.') : customer;
  };
  const ordersOf = (id: number) => all<{ id: number }>('SELECT id FROM orders WHERE customer_id = ? ORDER BY id', id).map((o) => o.id);

  /** O orçamento rápido não tem cadastro, então a ligação é pelo telefone ou pela ordem que ele gerou. */
  const estimates = (customer: Customer, orders: number[]) => estimatesOf(db, '1 ORDER BY e.id').filter((e) => (customer.phone && phoneKey(e.phone) === phoneKey(customer.phone)) || (e.orderId !== null && orders.includes(e.orderId)));

  const appointments = (customer: Customer, orders: number[]) => appointmentsOf(db, '1 ORDER BY a.id').filter((a) => (customer.phone && phoneKey(a.phone) === phoneKey(customer.phone)) || (a.orderId !== null && orders.includes(a.orderId)));

  api.get('/admin/customers/:id/export', (c) => {
    const customer = find(idParam(c));
    const orders = ordersOf(customer.id).map(orderDetail);
    const sales = readSales(db, 's.customer_id = ? ORDER BY s.id', customer.id);
    const used = all<{ id: number; day: string; name: string; serial: string; cents: number }>("SELECT id, day, trim(device_type || ' ' || brand || ' ' || model) name, serial, buy_cents cents FROM used_devices WHERE seller_id = ? AND canceled_at IS NULL ORDER BY id", customer.id);
    const files: [string, string | Uint8Array][] = [['dados.xlsx', workbook([
      { name: 'Cadastro', header: ['Campo', 'Valor'], widths: [22, 60], rows: [['Nome', customer.name], ['Telefone', customer.phone], ['E-mail', customer.email], ['CPF ou CNPJ', customer.document], ['Observações', customer.notes], ['Como conheceu a loja', customer.source], ['Cadastrado em', date(customer.createdAt)]] },
      { name: 'Ordens', header: ['Ordem', 'Recebida', 'Entregue', 'Situação', 'Aparelho', 'Série ou IMEI', 'Acessórios', 'Estado', 'Defeito relatado', 'Diagnóstico', 'Laudo técnico', 'Itens', 'Total'], widths: [9, 12, 12, 22, 28, 22, 24, 24, 36, 36, 40, 40, 14],
        rows: orders.map((o) => [number(o.id), date(o.createdAt), date(o.deliveredAt), STATUS_LABEL[o.status], [o.deviceType, o.brand, o.model].filter(Boolean).join(' '), o.serial, o.accessories, o.condition, o.reportedIssue, o.diagnosis, o.report && [o.report.text, o.report.verdict && VERDICT_LABEL[o.report.verdict]].filter(Boolean).join(' '),
          o.items.filter((i) => i.chosen).map((i) => `${i.quantity} × ${i.description}`).join('; '), { money: orderTotal(o) }]) },
      { name: 'Histórico', header: ['Ordem', 'Data', 'Registro'], widths: [9, 12, 90], rows: orders.flatMap((o) => [...o.events].reverse().map((e): Cell[] => [number(o.id), date(e.createdAt), e.message])) },
      { name: 'Pagamentos', header: ['Origem', 'Data', 'Forma', 'Valor'], widths: [18, 12, 14, 14], rows: [
        ...orders.flatMap((o) => o.payments.filter((p) => !p.voided).map((p): Cell[] => [`Ordem ${number(o.id)}`, date(p.day), METHOD_LABEL[p.method], { money: p.kind === 'refund' ? -p.amountCents : p.amountCents }])),
        ...sales.filter((s) => !s.voided).flatMap((s) => s.payments.map((p): Cell[] => [`Venda ${number(s.id)}`, date(s.day), METHOD_LABEL[p.method], { money: p.amountCents }])),
        ...all<{ sale: number; day: string; method: Method; cents: number }>(`SELECT i.sale_id sale, p.day, p.method, p.amount_cents cents FROM installment_payments p JOIN sale_installments i ON i.id = p.installment_id JOIN sales s ON s.id = i.sale_id
          WHERE s.customer_id = ? AND s.voided_at IS NULL AND p.voided_at IS NULL AND p.return_id IS NULL ORDER BY p.id`, customer.id).map((p): Cell[] => [`Venda ${number(p.sale)}`, date(p.day), METHOD_LABEL[p.method], { money: p.cents }]),
      ] },
      { name: 'Compras', header: ['Venda', 'Data', 'Produtos', 'Total', 'Garantia até'], widths: [9, 12, 60, 14, 14], rows: sales.map((s) => [number(s.id), date(s.day), s.items.map((i) => `${i.quantity} × ${i.description}`).join('; '), { money: s.totalCents }, date(s.warrantyUntil)]) },
      { name: 'Aparelhos vendidos à loja', header: ['Número', 'Data', 'Aparelho', 'Série', 'Valor'], widths: [9, 12, 36, 22, 14], rows: used.map((d) => [number(d.id), date(d.day), d.name, d.serial, { money: d.cents }]) },
      { name: 'Orçamentos rápidos', header: ['Data', 'Nome', 'Telefone', 'Aparelho', 'Problema', 'Serviço', 'Valor'], widths: [12, 28, 18, 28, 36, 36, 14],
        rows: estimates(customer, orders.map((o) => o.id)).map((e) => [date(e.createdAt), e.name, e.phone, [e.deviceType, e.brand, e.model].filter(Boolean).join(' '), e.issue, e.service, { money: e.priceCents }]) },
      { name: 'Horários marcados', header: ['Dia', 'Hora', 'Tipo', 'Nome', 'Telefone', 'Endereço', 'Aparelho', 'Observações'], widths: [12, 8, 12, 28, 18, 36, 28, 36],
        rows: appointments(customer, orders.map((o) => o.id)).map((a) => [date(a.day), a.time, APPOINTMENT_LABEL[a.kind], a.name, a.phone, a.address, [a.deviceType, a.model].filter(Boolean).join(' '), a.notes]) },
      { name: 'Aparelhos reserva', header: ['Ordem', 'Aparelho', 'Emprestado', 'Devolvido', 'Estado', 'Acessórios', 'Assinado por'], widths: [9, 28, 12, 12, 36, 24, 28],
        rows: orders.flatMap((o) => o.loans.map((l): Cell[] => [number(o.id), l.loanerName, date(l.day), date(l.returnedDay), l.condition, l.accessories, l.signedName])) },
    ])]];
    for (const o of orders) {
      for (const p of db.prepare('SELECT id, stage, jpeg FROM photos WHERE order_id = ? ORDER BY id').all(o.id) as unknown as { id: number; stage: string; jpeg: Uint8Array }[]) files.push([`fotos/ordem-${number(o.id)}-${p.stage === 'in' ? 'entrada' : 'saida'}-${p.id}.jpg`, p.jpeg]);
      for (const s of db.prepare('SELECT stage, png FROM signatures WHERE order_id = ?').all(o.id) as unknown as { stage: string; png: Uint8Array }[]) files.push([`assinaturas/ordem-${number(o.id)}-${s.stage === 'in' ? 'entrada' : 'retirada'}.png`, s.png]);
    }
    for (const l of db.prepare('SELECT l.id, l.order_id orderId, l.png FROM loans l JOIN orders o ON o.id = l.order_id WHERE o.customer_id = ? AND l.png IS NOT NULL').all(customer.id) as unknown as { id: number; orderId: number; png: Uint8Array }[]) files.push([`assinaturas/ordem-${number(l.orderId)}-reserva-${l.id}.png`, l.png]);
    audit(c.var.user.id, 'customers', `Cópia dos dados do cliente ${customer.id} gerada`);
    return c.body(zip(files), 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="dados-do-cliente-${customer.id}.zip"` });
  });

  /** Não dá para desfazer. O que é dinheiro, peça e aparelho fica, sem ligação com a pessoa. */
  api.post('/admin/customers/:id/erase', (c) => {
    const id = idParam(c);
    transaction(db, () => {
      const customer = find(id);
      const orders = ordersOf(id);
      if (get("SELECT 1 FROM orders WHERE customer_id = ? AND status NOT IN ('delivered', 'canceled')", id)) fail(409, 'Este cliente tem uma ordem em andamento. Entregue ou cancele a ordem antes de apagar os dados.');
      if (openBalances(db).some((o) => o.customerId === id) || openInstallments(db).some((i) => i.customerId === id)) fail(409, 'Este cliente tem valores em aberto. Acerte a conta antes de apagar os dados.');
      if (loansOf(db, 'l.returned_day IS NULL AND o.customer_id = ?', id).length) fail(409, 'Este cliente está com um aparelho reserva da loja. Registre a devolução antes de apagar os dados.');
      if (get('SELECT 1 FROM used_devices WHERE seller_id = ? AND canceled_at IS NULL', id)) fail(409, 'Este cliente vendeu um aparelho usado para a loja. O cadastro comprova a origem do aparelho e precisa ser guardado.');
      run("UPDATE customers SET name = ?, phone = '', email = '', document = '', notes = '', billing_days = NULL, erased_at = ? WHERE id = ?", ERASED, now(), id);
      for (const e of estimates(customer, orders)) run('DELETE FROM estimates WHERE id = ?', e.id);
      for (const a of appointments(customer, orders)) run('DELETE FROM appointments WHERE id = ?', a.id);
      // Entre os registros, só as mudanças de situação não têm texto livre nem nomes.
      const kept = Object.values(STATUS_LABEL).map((label) => `'${label}'`).join(', ');
      for (const order of orders) {
        run("UPDATE orders SET token = ?, serial = '', accessories = '', condition = '', reported_issue = 'Apagado a pedido do cliente', diagnosis = '', unlock = '', shelf = '', report_text = '', report_verdict = '', report_day = NULL WHERE id = ?", newToken(16), order);
        run('DELETE FROM photos WHERE order_id = ?', order);
        run('DELETE FROM signatures WHERE order_id = ?', order);
        run("UPDATE loans SET signed_name = '', png = NULL, condition = '', accessories = '', returned_note = '' WHERE order_id = ?", order);
        run("UPDATE outsourced SET description = '' WHERE order_id = ?", order);
        run("UPDATE claims SET reason = '' WHERE order_id = ?", order);
        run(`DELETE FROM order_events WHERE order_id = ? AND message NOT IN (${kept})`, order);
        run('INSERT INTO order_events (order_id, user_id, message, public, created_at) VALUES (?, ?, ?, 0, ?)', order, c.var.user.id, 'Dados do cliente apagados a pedido dele', now());
      }
      run("UPDATE sale_returns SET reason = '' WHERE sale_id IN (SELECT id FROM sales WHERE customer_id = ?)", id);
      run("UPDATE claims SET reason = '' WHERE return_id IN (SELECT r.id FROM sale_returns r JOIN sales s ON s.id = r.sale_id WHERE s.customer_id = ?)", id);
      run("UPDATE sales SET note = '' WHERE customer_id = ?", id);
      // O registro de mudanças cita o nome e o telefone quando dois cadastros são juntados.
      run('UPDATE audit SET message = replace(message, ?, ?) WHERE instr(message, ?) > 0', customer.name, ERASED, customer.name);
      if (customer.phone) run("UPDATE audit SET message = replace(message, ?, 'telefone apagado') WHERE instr(message, ?) > 0", customer.phone, customer.phone);
      audit(c.var.user.id, 'customers', `Dados do cliente ${id} apagados a pedido dele. Ordens: ${orders.length}`);
    });
    return c.json({ ok: true });
  });
}

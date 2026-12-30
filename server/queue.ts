/** Fila de avisos: quem precisa de uma mensagem hoje. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { FORGOTTEN_DAYS, loanLate, type OrderSummary, type QueueItem, type User } from '../shared/domain.ts';
import type { MessageKind } from '../shared/messages.ts';
import { appointmentsOf } from './appointments.ts';
import { invoicesOf } from './companies.ts';
import { openInstallments } from './credit.ts';
import { estimatesOf } from './estimates.ts';
import { addDays, dayStart, localDay, queries } from './http.ts';
import { openBalances } from './management.ts';
import { loansOf } from './outside.ts';

/** De quantos em quantos dias o mesmo aviso volta para a fila se nada mudar. O pós-venda é uma vez só. */
const REPEAT: Partial<Record<MessageKind, number>> = { quote: 2, expired: 7, ready: 7, forgotten: 7, debt: 7, installment: 3, invoice: 7, loan: 3 };
/** Quem pediu preço e não voltou recebe um lembrete só, enquanto o assunto ainda está fresco. */
const ESTIMATE_FROM = 2;
const ESTIMATE_UNTIL = 30;
const NONE = { order: null, installment: null, estimate: null, invoice: null, appointment: null };
/** O pós-venda espera o cliente usar o aparelho, e não cobra opinião de entregas antigas. */
const REVIEW_FROM = 3;
const REVIEW_UNTIL = 15;

export function messageQueue(db: DatabaseSync, summary: string): QueueItem[] {
  const today = localDay();
  const { all, get } = queries(db);
  /** O aviso conta só se veio depois do que aconteceu: um orçamento refeito precisa de outro. */
  const pending = (kind: MessageKind, since: string, last: string | null) => {
    if (!last || last < since) return true;
    const repeat = REPEAT[kind];
    return repeat !== undefined && localDay(new Date(last)) <= addDays(today, -repeat);
  };
  const orders = (kind: MessageKind, since: string, where: string, ...args: string[]) =>
    all<OrderSummary & { token: string; since: string; lastNotice: string | null }>(`${summary.replace('SELECT ', `SELECT o.token, ${since} since, (SELECT MAX(created_at) FROM notices WHERE order_id = o.id AND kind = '${kind}') lastNotice, `)}
      WHERE ${where} ORDER BY since, o.id`, ...args).filter((o) => pending(kind, o.since, o.lastNotice))
      .map(({ since: at, lastNotice, ...order }): QueueItem => ({ ...NONE, kind, order, since: at, lastNotice, cents: 0 }));
  const sent = 'COALESCE(o.quote_sent_at, o.created_at)';
  const ready = 'COALESCE(o.ready_at, o.created_at)';
  const forgotten = dayStart(addDays(today, 1 - FORGOTTEN_DAYS));
  const balances = openBalances(db);
  // Empresa com fatura não é cobrada ordem por ordem.
  const debts = balances.filter((o) => o.balanceCents > 0 && !o.billed);
  return [
    ...appointmentsOf(db, "a.status = 'open' AND a.notified_at IS NULL AND a.day BETWEEN ? AND ? ORDER BY a.day, a.time, a.id", today, addDays(today, 1))
      .map((a): QueueItem => ({ ...NONE, kind: 'appointment', appointment: a, since: a.day, lastNotice: null, cents: 0 })),
    ...orders('ready', ready, `o.status = 'ready' AND ${ready} >= ?`, forgotten),
    ...orders('quote', sent, "o.status = 'awaiting_approval' AND (o.quote_until IS NULL OR o.quote_until >= ?)", today),
    ...orders('expired', sent, "o.status = 'awaiting_approval' AND o.quote_until < ?", today),
    ...openInstallments(db).filter((i) => i.due <= today && pending('installment', dayStart(i.due), i.lastNotice))
      .map((i): QueueItem => ({ ...NONE, kind: 'installment', installment: i, since: i.due, lastNotice: i.lastNotice, cents: i.openCents })),
    // Quem levou o aparelho hoje e combinou de pagar depois não é cobrado no mesmo dia.
    ...debts.filter((o) => localDay(new Date(o.closedAt)) < today).flatMap((o): QueueItem[] => {
      const lastNotice = get<{ at: string | null }>("SELECT MAX(created_at) at FROM notices WHERE order_id = ? AND kind = 'debt'", o.id)!.at;
      return pending('debt', o.closedAt, lastNotice) ? [{ ...NONE, kind: 'debt', order: { ...o, quoteUntil: null }, since: o.closedAt, lastNotice, cents: o.balanceCents }] : [];
    }),
    // A fatura é enviada quando fecha, e cobrada de novo a partir do vencimento.
    ...invoicesOf(db, balances, 'f.voided_at IS NULL').filter((f) => f.openCents > 0 && (!f.notifiedAt || (f.due <= today && pending('invoice', dayStart(f.due), f.notifiedAt))))
      .map((f): QueueItem => ({ ...NONE, kind: 'invoice', invoice: f, since: f.due, lastNotice: f.notifiedAt, cents: f.openCents })),
    ...loansOf(db, 'l.returned_day IS NULL').filter((l) => loanLate(l, today)).flatMap((l): QueueItem[] => {
      const order = get<OrderSummary & { token: string; lastNotice: string | null }>(`${summary.replace('SELECT ', "SELECT o.token, (SELECT MAX(created_at) FROM notices WHERE order_id = o.id AND kind = 'loan') lastNotice, ")} WHERE o.id = ?`, l.orderId)!;
      return pending('loan', dayStart(l.day), order.lastNotice) ? [{ ...NONE, kind: 'loan', order: { ...order, loaner: l.loanerName }, since: l.due ?? l.day, lastNotice: order.lastNotice, cents: 0 }] : [];
    }),
    ...estimatesOf(db, "e.status = 'open' AND e.notified_at IS NULL AND e.created_at < ? AND e.created_at >= ? ORDER BY e.id", dayStart(addDays(today, 1 - ESTIMATE_FROM)), dayStart(addDays(today, -ESTIMATE_UNTIL)))
      .map((e): QueueItem => ({ ...NONE, kind: 'estimate', estimate: e, since: e.createdAt, lastNotice: null, cents: e.priceCents })),
    ...orders('forgotten', ready, `o.status = 'ready' AND ${ready} < ?`, forgotten),
    ...orders('review', 'o.delivered_at', `o.status = 'delivered' AND o.quote_status <> 'rejected' AND o.delivered_at < ? AND o.delivered_at >= ?
      AND NOT EXISTS (SELECT 1 FROM orders w WHERE w.warranty_of = o.id)`, dayStart(addDays(today, 1 - REVIEW_FROM)), dayStart(addDays(today, -REVIEW_UNTIL)))
      .filter((x) => !debts.some((o) => o.id === x.order!.id)),
  ];
}

export function registerQueueRoute(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, summary: string) {
  api.get('/queue', (c) => c.json(messageQueue(db, summary)));
}

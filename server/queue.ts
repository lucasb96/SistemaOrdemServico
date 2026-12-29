/** Fila de avisos: quem precisa de uma mensagem hoje. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { FORGOTTEN_DAYS, type OrderSummary, type QueueItem, type User } from '../shared/domain.ts';
import type { MessageKind } from '../shared/messages.ts';
import { openInstallments } from './credit.ts';
import { addDays, dayStart, localDay, queries } from './http.ts';
import { openBalances } from './management.ts';

/** De quantos em quantos dias o mesmo aviso volta para a fila se nada mudar. O pós-venda é uma vez só. */
const REPEAT: Partial<Record<MessageKind, number>> = { quote: 2, expired: 7, ready: 7, forgotten: 7, debt: 7, installment: 3 };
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
      .map(({ since: at, lastNotice, ...order }): QueueItem => ({ kind, order, installment: null, since: at, lastNotice, cents: 0 }));
  const sent = 'COALESCE(o.quote_sent_at, o.created_at)';
  const ready = 'COALESCE(o.ready_at, o.created_at)';
  const forgotten = dayStart(addDays(today, 1 - FORGOTTEN_DAYS));
  const debts = openBalances(db).filter((o) => o.balanceCents > 0);
  return [
    ...orders('ready', ready, `o.status = 'ready' AND ${ready} >= ?`, forgotten),
    ...orders('quote', sent, "o.status = 'awaiting_approval' AND (o.quote_until IS NULL OR o.quote_until >= ?)", today),
    ...orders('expired', sent, "o.status = 'awaiting_approval' AND o.quote_until < ?", today),
    ...openInstallments(db).filter((i) => i.due <= today && pending('installment', dayStart(i.due), i.lastNotice))
      .map((i): QueueItem => ({ kind: 'installment', order: null, installment: i, since: i.due, lastNotice: i.lastNotice, cents: i.openCents })),
    // Quem levou o aparelho hoje e combinou de pagar depois não é cobrado no mesmo dia.
    ...debts.filter((o) => localDay(new Date(o.closedAt)) < today).flatMap((o): QueueItem[] => {
      const lastNotice = get<{ at: string | null }>("SELECT MAX(created_at) at FROM notices WHERE order_id = ? AND kind = 'debt'", o.id)!.at;
      return pending('debt', o.closedAt, lastNotice) ? [{ kind: 'debt', order: { ...o, quoteUntil: null }, installment: null, since: o.closedAt, lastNotice, cents: o.balanceCents }] : [];
    }),
    ...orders('forgotten', ready, `o.status = 'ready' AND ${ready} < ?`, forgotten),
    ...orders('review', 'o.delivered_at', `o.status = 'delivered' AND o.quote_status <> 'rejected' AND o.delivered_at < ? AND o.delivered_at >= ?
      AND NOT EXISTS (SELECT 1 FROM orders w WHERE w.warranty_of = o.id)`, dayStart(addDays(today, 1 - REVIEW_FROM)), dayStart(addDays(today, -REVIEW_UNTIL)))
      .filter((x) => !debts.some((o) => o.id === x.order!.id)),
  ];
}

export function registerQueueRoute(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, summary: string) {
  api.get('/queue', (c) => c.json(messageQueue(db, summary)));
}

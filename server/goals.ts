/** Metas do mês e comparação com o mês anterior. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type GoalReport, type Goals, money, type Report, reportTotals, type User } from '../shared/domain.ts';
import { type Audit, describeChanges } from './audit.ts';
import { addDays, body, cents, localDay, queries } from './http.ts';

export function registerGoalRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, report: (from: string, to: string) => Report, audit: Audit) {
  const { get, run } = queries(db);
  const goals = () => get<Goals>('SELECT goal_revenue_cents revenueCents, goal_profit_cents profitCents, goal_orders orders FROM shop')!;
  const totals = (from: string, to: string): Goals => {
    const r = report(from, to);
    return { revenueCents: r.billedCents + r.feesCents + r.salesCents, profitCents: reportTotals(r).profit, orders: r.delivered };
  };
  function goalReport(month: string): GoalReport {
    const today = localDay();
    const first = `${month}-01`;
    const last = addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1);
    const running = month === today.slice(0, 7);
    const to = running ? today : last;
    const previousLast = addDays(first, -1);
    const sameDay = `${previousLast.slice(0, 8)}${to.slice(8)}`;
    // No último dia do mês, a comparação é com o mês anterior inteiro.
    const previousTo = to === last || sameDay > previousLast ? previousLast : sameDay;
    return { month, running, to, previousTo, goals: goals(), current: totals(first, to), previous: totals(`${previousLast.slice(0, 8)}01`, previousTo) };
  }
  api.get('/admin/goals', (c) => c.json(goalReport(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido.').parse(c.req.query('month') ?? localDay().slice(0, 7)))));
  api.put('/admin/goals', async (c) => {
    const v = await body(c, z.object({ revenueCents: cents, profitCents: cents, orders: z.int().min(0).max(99_999) }));
    const before = goals();
    run('UPDATE shop SET goal_revenue_cents = ?, goal_profit_cents = ?, goal_orders = ?', v.revenueCents, v.profitCents, v.orders);
    const changed = describeChanges(before, v, { revenueCents: ['Meta de faturamento', money], profitCents: ['Meta de lucro', money], orders: ['Meta de ordens'] });
    if (changed) audit(c.var.user.id, 'settings', changed);
    return c.json(goals());
  });
}

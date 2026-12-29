/** Registro de quem mudou preços, percentuais, acessos e ajustes. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import type { AuditArea, AuditList, User } from '../shared/domain.ts';
import { now, queries } from './http.ts';

const PAGE = 50;
export type Audit = (userId: number, area: AuditArea, message: string) => void;
export const createAudit = (db: DatabaseSync): Audit => (userId, area, message) =>
  void queries(db).run('INSERT INTO audit (user_id, area, message, created_at) VALUES (?, ?, ?, ?)', userId, area, message, now());

type Labels<T> = { [K in keyof T]?: [string, ((value: never) => string)?] };
/** "Preço: de R$ 10,00 para R$ 12,00; Nome: de A para B", ou vazio se nada mudou. */
export function describeChanges<T extends object>(before: T, after: T, labels: Labels<T>) {
  const show = (value: unknown, format?: (value: never) => string) => (format ? format(value as never) : value === '' || value === null ? 'vazio' : String(value));
  return (Object.entries(labels) as [keyof T, [string, ((value: never) => string)?]][])
    .filter(([key]) => before[key] !== after[key]).map(([key, [label, format]]) => `${label}: de ${show(before[key], format)} para ${show(after[key], format)}`).join('; ');
}

export function registerAuditRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync) {
  api.get('/admin/audit', (c) => {
    const area = c.req.query('area') ?? '';
    const offset = Math.max(0, Math.trunc(Number(c.req.query('offset')) || 0));
    const rows = queries(db).all<AuditList['entries'][number]>(`SELECT a.id, a.area, a.message, a.created_at createdAt, u.name author FROM audit a JOIN users u ON u.id = a.user_id
      WHERE ? IN ('', a.area) ORDER BY a.id DESC LIMIT ? OFFSET ?`, area, PAGE + 1, offset);
    return c.json({ entries: rows.slice(0, PAGE), hasMore: rows.length > PAGE } satisfies AuditList);
  });
}

import type { DatabaseSync } from 'node:sqlite';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 429, message: string): never => {
  throw new HTTPException(status, { message });
};

export const text = (max: number) => z.string().trim().max(max, `Use até ${max} caracteres.`);
export const required = (max: number) => text(max).min(1, 'Preencha este campo.');
export const cents = z.int().min(0, 'Valor inválido.').max(100_000_000, 'Valor muito alto.');

export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json: unknown = await c.req.json().catch(() => fail(400, 'Dados inválidos.'));
  return schema.parse(json);
}
export const idParam = (c: Context, name = 'id') => {
  const id = Number(c.req.param(name));
  return Number.isSafeInteger(id) && id > 0 ? id : fail(404, 'Não encontrado.');
};

type Arg = string | number | null;
export const queries = (db: DatabaseSync) => ({
  all: <T>(sql: string, ...args: Arg[]) => db.prepare(sql).all(...args) as unknown as T[],
  get: <T>(sql: string, ...args: Arg[]) => db.prepare(sql).get(...args) as unknown as T | undefined,
  run: (sql: string, ...args: Arg[]) => db.prepare(sql).run(...args),
});

export const now = () => new Date().toISOString();
/** Dia no fuso do servidor (variável TZ, ou o fuso do computador). */
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atMidnight = (day: string) => new Date(`${day}T00:00:00`);
export const addDays = (day: string, days: number) => {
  const d = atMidnight(day);
  d.setDate(d.getDate() + days);
  return localDay(d);
};
/** Instante em que o dia começa, para comparar com datas gravadas em UTC. */
export const dayStart = (day: string) => atMidnight(day).toISOString();

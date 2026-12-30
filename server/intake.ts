/** Senha de desbloqueio e assinaturas do cliente. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { type OrderDetail, type PhotoStage, type Signature, type Status, type Unlock, type User } from '../shared/domain.ts';
import { transaction } from './db.ts';
import { body, fail, idParam, now, queries, required } from './http.ts';

export const unlockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), value: required(60) }),
  z.object({ kind: z.literal('pattern'), value: z.string().regex(/^[1-9]{4,9}$/, 'O desenho precisa de pelo menos 4 pontos.').refine((v) => new Set(v).size === v.length, 'O desenho não pode repetir pontos.') }),
]).nullable();
export const signatureSchema = z.object({ name: required(120), image: z.string().max(200_000, 'A assinatura ficou grande demais.').regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, 'Assinatura inválida.') });
export function readPng(image: string, error = 'Assinatura inválida.') {
  const png = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
  return png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? png : fail(400, error);
}
export const parseUnlock = (stored: unknown) => (stored ? JSON.parse(String(stored)) as Unlock : null);

export const signaturesOf = (db: DatabaseSync, orderId: number) =>
  queries(db).all<Signature>('SELECT stage, name, created_at createdAt FROM signatures WHERE order_id = ? ORDER BY stage', orderId);

interface Deps {
  orderRow: (id: number) => { id: number; status: Status; unlock: Unlock | null };
  orderDetail: (id: number) => OrderDetail;
  addEvent: (orderId: number, userId: number | null, message: string, isPublic: boolean) => void;
}
export function registerIntakeRoutes(api: Hono<{ Variables: { user: User } }>, db: DatabaseSync, { orderRow, orderDetail, addEvent }: Deps) {
  const { get, run } = queries(db);
  const isClosed = (status: Status) => status === 'delivered' || status === 'canceled';

  api.put('/orders/:id/unlock', async (c) => {
    const { unlock } = await body(c, z.object({ unlock: unlockSchema }));
    const id = idParam(c);
    transaction(db, () => {
      if (isClosed(orderRow(id).status)) fail(409, 'Esta ordem já foi encerrada.');
      run('UPDATE orders SET unlock = ? WHERE id = ?', unlock ? JSON.stringify(unlock) : '', id);
      // O histórico registra a mudança, nunca a senha.
      addEvent(id, c.var.user.id, unlock ? 'Senha do aparelho registrada' : 'Senha do aparelho apagada', false);
    });
    return c.json(orderDetail(id));
  });

  api.post('/orders/:id/signatures/:stage{in|out}', async (c) => {
    const stage = c.req.param('stage') as PhotoStage;
    const v = await body(c, signatureSchema);
    const png = readPng(v.image);
    const id = idParam(c);
    transaction(db, () => {
      const { status } = orderRow(id);
      const signed = get('SELECT 1 FROM signatures WHERE order_id = ? AND stage = ?', id, stage) !== undefined;
      if (stage === 'in' && isClosed(status)) fail(409, 'Esta ordem já foi encerrada.');
      if (stage === 'out' && status !== 'ready' && status !== 'delivered') fail(409, 'A retirada só pode ser assinada quando o aparelho estiver pronto.');
      if (signed && isClosed(status)) fail(409, 'A retirada já foi assinada.');
      db.prepare('INSERT OR REPLACE INTO signatures (order_id, stage, name, png, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, stage, v.name, png, c.var.user.id, now());
      addEvent(id, c.var.user.id, `${stage === 'in' ? 'Entrada' : 'Retirada'} assinada${signed ? ' de novo' : ''} por ${v.name}`, true);
    });
    return c.json(orderDetail(id), 201);
  });
  api.get('/orders/:id/signatures/:stage{in|out}', (c) => {
    const row = get<{ png: Uint8Array<ArrayBuffer> }>('SELECT png FROM signatures WHERE order_id = ? AND stage = ?', idParam(c), c.req.param('stage')) ?? fail(404, 'Assinatura não encontrada.');
    return c.body(row.png, 200, { 'Content-Type': 'image/png' });
  });
}

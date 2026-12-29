/** Toda mudança de quantidade passa por aqui, para o estoque e o histórico nunca discordarem. */
import type { DatabaseSync } from 'node:sqlite';
import { fail, now, queries } from './http.ts';

export function moveStock(db: DatabaseSync, partId: number, userId: number, delta: number, reason: string) {
  const { get, run } = queries(db);
  const part = get<{ name: string; quantity: number; cost: number; price: number }>('SELECT name, quantity, cost_cents cost, price_cents price FROM parts WHERE id = ?', partId) ?? fail(404, 'Peça não encontrada no estoque.');
  if (part.quantity + delta < 0) fail(409, `Estoque insuficiente de ${part.name}: há ${part.quantity}.`);
  run('UPDATE parts SET quantity = quantity + ? WHERE id = ?', delta, partId);
  run('INSERT INTO stock_movements (part_id, user_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?)', partId, userId, delta, reason, now());
  return part;
}
/** Chegada de compra: também dá baixa no que estava pedido ao fornecedor. */
export function receiveStock(db: DatabaseSync, partId: number, userId: number, quantity: number, reason: string) {
  const part = moveStock(db, partId, userId, quantity, reason);
  queries(db).run('UPDATE parts SET ordered_at = CASE WHEN ordered_quantity > ? THEN ordered_at END, ordered_quantity = MAX(0, ordered_quantity - ?) WHERE id = ?', quantity, quantity, partId);
  return part;
}

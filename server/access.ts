/** Quem pode o quê. Administradores podem tudo; os demais, só o que o administrador marcou. */
import type { Context } from 'hono';
import { can, type Permission, PERMISSION_LABEL, type User } from '../shared/domain.ts';
import { fail } from './http.ts';

export function requires(c: Context<{ Variables: { user: User } }>, permission: Permission) {
  if (!can(c.var.user, permission)) fail(403, `Seu acesso não permite: ${PERMISSION_LABEL[permission].toLowerCase()}. Peça a um administrador.`);
}

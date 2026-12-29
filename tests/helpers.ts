import assert from 'node:assert/strict';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import type { OrderDetail } from '../shared/domain.ts';

export function client(app: ReturnType<typeof createApp>) {
  let cookie = '';
  return async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, {
      method, headers: { 'content-type': 'application/json', cookie }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return { status: res.status, data: (await res.json()) as T };
  };
}
export const admin = { name: 'Ana', email: 'ana@loja.com', password: 'senha-forte', shopName: 'Loja' };
export const order = { deviceType: 'Celular', brand: 'Acme', model: 'X', serial: 'SN-SECRETO', reportedIssue: 'Não liga', customer: { name: 'Bia Souza', phone: '(11) 95555-0100' }, samePhone: true };
export const items = [{ kind: 'part', description: 'Tela', quantity: 2, unitCents: 1050 }];

export async function setup() {
  const app = createApp(openDb(':memory:'));
  const staff = client(app);
  assert.equal((await staff('POST', '/setup', admin)).status, 200);
  const { data } = await staff<{ id: number }>('POST', '/orders', order);
  const detail = async () => (await staff<OrderDetail>('GET', `/orders/${data.id}`)).data;
  return { app, staff, guest: client(app), id: data.id, detail };
}

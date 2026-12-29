/** Liga o servidor só neste computador ou também na rede da loja, sem precisar reiniciar. */
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { serve } from '@hono/node-server';
import type { NetworkStatus } from '../shared/domain.ts';
import { fail, queries } from './http.ts';

type Fetch = Parameters<typeof serve>[0]['fetch'];
const LOOPBACK = '127.0.0.1';
const isLoopback = (host: string) => host === 'localhost' || host === '::1' || host.startsWith('127.');

/** Endereço que o Windows usaria para sair para a rede. "Conectar" um socket UDP não envia nada. */
export async function lanAddress(): Promise<string | null> {
  const routed = await new Promise<string | null>((resolve) => {
    const socket = createSocket('udp4');
    const done = (address: string | null) => { socket.close(); resolve(address); };
    socket.once('error', () => done(null));
    socket.connect(53, '192.0.2.1', () => done(socket.address().address));
  });
  if (routed && routed !== '0.0.0.0' && !isLoopback(routed)) return routed;
  return Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address ?? null;
}

export function createNetwork(db: DatabaseSync, port: number, fixedHost?: string) {
  const { get, run } = queries(db);
  let server: ReturnType<typeof serve> | null = null;
  let fetch: Fetch;
  const enabled = () => (fixedHost ? !isLoopback(fixedHost) : get<{ on: number }>('SELECT lan_access "on" FROM shop')!.on === 1);
  const save = (on: boolean) => run('UPDATE shop SET lan_access = ?', on ? 1 : 0);

  const listen = (hostname: string) => new Promise<void>((resolve, reject) => {
    const next = serve({ fetch, port, hostname }, () => { server = next; resolve(); });
    next.once('error', reject);
  });
  async function swap(hostname: string) {
    // Fecha só a escuta: a resposta em andamento termina no servidor antigo.
    server?.close();
    for (let attempt = 0; ; attempt++) {
      try { return await listen(hostname); } catch (error) {
        if (attempt >= 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }
  return {
    start(handler: Fetch) {
      fetch = handler;
      return listen(fixedHost ?? (enabled() ? '0.0.0.0' : LOOPBACK));
    },
    async status(): Promise<NetworkStatus> {
      const on = enabled();
      const address = on ? await lanAddress() : null;
      return { enabled: on, url: address && `http://${address}:${port}`, fixed: fixedHost !== undefined };
    },
    async set(on: boolean) {
      if (on === enabled()) return;
      try {
        await swap(on ? '0.0.0.0' : LOOPBACK);
        save(on);
      } catch (error) {
        console.error('Falha ao mudar o acesso pela rede:', error);
        await swap(on ? LOOPBACK : '0.0.0.0');
        fail(409, 'Não foi possível mudar o acesso pela rede. Tente de novo.');
      }
    },
    close: () => server?.close(),
  };
}
export type Network = Pick<ReturnType<typeof createNetwork>, 'status' | 'set'>;

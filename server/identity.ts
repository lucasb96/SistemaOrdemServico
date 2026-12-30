/** Logo dos impressos e as listas que a loja monta: verificação, textos prontos e origem dos clientes. */
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { z } from 'zod';
import { checkKey, checkLabel, DEFAULT_CHECKLISTS, DEFAULT_SOURCES, DEFAULT_TEXTS, plain, type ReadyTexts, type Shop, TEXT_KINDS, type User } from '../shared/domain.ts';
import type { Audit } from './audit.ts';
import { body, fail, now, queries, required, text } from './http.ts';
import { readPng } from './intake.ts';

type Api = Hono<{ Variables: { user: User } }>;
/** Aberta, porque o cliente também vê a logo no link de acompanhamento. */
export function registerLogoRoute(api: Api, db: DatabaseSync) {
  api.get('/logo', (c) => {
    const { logo } = queries(db).get<{ logo: Uint8Array<ArrayBuffer> | null }>('SELECT logo FROM shop')!;
    return logo ? c.body(logo, 200, { 'Content-Type': 'image/png' }) : fail(404, 'A loja não tem logo.');
  });
}

const unique = (list: string[]) => new Set(list.map(plain)).size === list.length;
export function registerIdentityRoutes(api: Api, db: DatabaseSync, { audit, shop }: { audit: Audit; shop: () => Shop }) {
  const { run } = queries(db);
  api.put('/admin/logo', async (c) => {
    const { image } = await body(c, z.object({ image: z.string().max(240_000, 'A imagem ficou grande demais. Use uma mais simples.').regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, 'Imagem inválida.') }));
    db.prepare('UPDATE shop SET logo = ?, logo_at = ?').run(readPng(image, 'Imagem inválida.'), now());
    audit(c.var.user.id, 'settings', 'Logo da loja trocada');
    return c.json(shop());
  });
  api.delete('/admin/logo', (c) => {
    run("UPDATE shop SET logo = NULL, logo_at = ''");
    audit(c.var.user.id, 'settings', 'Logo da loja retirada');
    return c.json(shop());
  });

  const label = required(60);
  const schema = z.object({
    checklists: z.array(z.object({ device: text(60), checks: z.array(label).min(1, 'Deixe pelo menos um teste em cada lista.').max(30).refine(unique, 'Há um teste repetido na mesma lista.') })).min(1).max(30)
      .refine((all) => all.some((s) => !s.device), 'Falta a lista dos outros aparelhos.').refine((all) => unique(all.map((s) => s.device)), 'Há duas listas para o mesmo tipo de aparelho.'),
    readyTexts: z.object(Object.fromEntries(TEXT_KINDS.map((k) => [k, z.array(required(500)).max(60)])) as Record<keyof ReadyTexts, z.ZodArray<z.ZodString>>),
    sources: z.array(label).max(30).refine(unique, 'Há uma origem repetida.'),
  }).partial();
  /** O que é igual ao original fica vazio no banco. */
  const own = (value: unknown, original: unknown) => (JSON.stringify(value) === JSON.stringify(original) ? '' : JSON.stringify(value));
  api.put('/admin/lists', async (c) => {
    const v = await body(c, schema);
    const before = shop();
    if (v.checklists) run('UPDATE shop SET checklists = ?', own(v.checklists.map((s) => ({ device: s.device, checks: s.checks.map((k) => checkKey(checkLabel(k))) })), DEFAULT_CHECKLISTS));
    if (v.readyTexts) run('UPDATE shop SET ready_texts = ?', own(v.readyTexts, DEFAULT_TEXTS));
    if (v.sources) run('UPDATE shop SET sources = ?', own(v.sources, DEFAULT_SOURCES));
    const after = shop();
    const changed = ([['checklists', 'listas de verificação'], ['readyTexts', 'textos prontos'], ['sources', 'origens dos clientes']] as const).filter(([k]) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map(([, name]) => name);
    if (changed.length) audit(c.var.user.id, 'settings', `Alterado em Atendimento: ${changed.join(', ')}`);
    return c.json(after);
  });
}

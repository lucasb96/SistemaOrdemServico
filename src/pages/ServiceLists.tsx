import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { CHECK_IDEAS, checkKey, checkLabel, type ChecklistSetup, DEFAULT_CHECKLISTS, DEFAULT_SOURCES, DEFAULT_TEXTS, plain, type ReadyTexts, TEXT_KINDS, TEXT_LABEL, type TextKind } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

/** Uma linha por item, que é o jeito mais rápido de editar e colar listas. */
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const TEXT_HINT: Record<TextKind, string> = { issue: 'Em Nova ordem', condition: 'Em Nova ordem', diagnosis: 'O cliente vê junto com o orçamento', report: 'No laudo impresso' };

/** Listas que aparecem no atendimento: testes, textos prontos e origem do cliente. */
export const ServiceLists = () => <><Checklists /><Texts /><Sources /></>;

function useLists() {
  const { shop, reload } = useSession();
  const { busy, error, run } = useAction();
  return { shop, busy, error, save: (body: object, text: string) => run(async () => { await api('PUT', '/admin/lists', body); await reload(); }, text) };
}

interface Draft { key: number; device: string; text: string }
let nextKey = 0;
const draft = (s: ChecklistSetup): Draft => ({ key: nextKey++, device: s.device, text: s.checks.map(checkLabel).join('\n') });
function Checklists() {
  const { shop, busy, error, save } = useLists();
  const [lists, setLists] = useState(() => [...shop.checklists].sort((a, b) => Number(Boolean(a.device)) - Number(Boolean(b.device))).map(draft));
  const change = (key: number, patch: Partial<Draft>) => setLists((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const ideas = Object.keys(CHECK_IDEAS).filter((type) => !lists.some((l) => plain(l.device.trim()) === plain(type)));
  const unnamed = lists.some((l, i) => i > 0 && !l.device.trim());
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void save({ checklists: lists.map((l) => ({ device: l.device.trim(), checks: lines(l.text).map(checkKey) })) }, 'Listas salvas'); }}>
      <h2>Verificação na entrada e na saída</h2>
      <p className="muted">Escreva um teste por linha. Cada tipo de aparelho pode ter a própria lista. Ordens abertas continuam com a lista em que começaram.</p>
      {lists.map((l, i) => <fieldset key={l.key} className="option-list"><legend>{i === 0 ? 'Todos os outros aparelhos' : l.device || 'Novo tipo'}</legend>
        {i > 0 && <div className="field half"><label htmlFor={`type-${l.key}`}>Tipo de aparelho</label><input id={`type-${l.key}`} required maxLength={60} value={l.device} onChange={(e) => change(l.key, { device: e.target.value })} /><small>Como é escrito na ordem</small></div>}
        <div className="field"><label htmlFor={`checks-${l.key}`}>Testes</label><textarea id={`checks-${l.key}`} rows={Math.min(12, Math.max(4, lines(l.text).length + 1))} required value={l.text} onChange={(e) => change(l.key, { text: e.target.value })} /></div>
        {i > 0 && <div><button type="button" className="btn quiet danger" onClick={() => setLists((all) => all.filter((x) => x.key !== l.key))}><Trash2 aria-hidden />Tirar esta lista</button></div>}</fieldset>)}
      <div className="actions"><span className="muted">Criar lista para:</span>{ideas.map((type) => <button key={type} type="button" className="btn" onClick={() => setLists((all) => [...all, draft({ device: type, checks: CHECK_IDEAS[type]! })])}><Plus aria-hidden />{type}</button>)}<button type="button" className="btn" onClick={() => setLists((all) => [...all, draft({ device: '', checks: [] })])}><Plus aria-hidden />Outro tipo</button></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy || unnamed}>Salvar listas</button><button type="button" className="btn quiet" onClick={() => setLists(DEFAULT_CHECKLISTS.map(draft))}>Voltar à lista original</button></div>
    </form>
  );
}

function Texts() {
  const { shop, busy, error, save } = useLists();
  const show = (all: ReadyTexts) => Object.fromEntries(TEXT_KINDS.map((k) => [k, all[k].join('\n')])) as Record<TextKind, string>;
  const [texts, setTexts] = useState(() => show(shop.readyTexts));
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void save({ readyTexts: Object.fromEntries(TEXT_KINDS.map((k) => [k, lines(texts[k])])) }, 'Textos salvos'); }}>
      <h2>Textos prontos</h2>
      <p className="muted">Aparecem em uma lista ao lado do campo, para não digitar o mesmo toda vez. Escreva um por linha.</p>
      {TEXT_KINDS.map((k) => <div key={k} className="field"><label htmlFor={`texts-${k}`}>{TEXT_LABEL[k]}</label><textarea id={`texts-${k}`} rows={5} value={texts[k]} onChange={(e) => setTexts((all) => ({ ...all, [k]: e.target.value }))} /><small>{TEXT_HINT[k]}</small></div>)}
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar textos</button><button type="button" className="btn quiet" onClick={() => setTexts(show(DEFAULT_TEXTS))}>Voltar aos originais</button></div>
    </form>
  );
}

function Sources() {
  const { shop, busy, error, save } = useLists();
  const [text, setText] = useState(() => shop.sources.join('\n'));
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void save({ sources: lines(text) }, 'Origens salvas'); }}>
      <h2>Como o cliente conheceu a loja</h2>
      <p className="muted">A pergunta aparece ao cadastrar um cliente. O resultado fica em Relatórios, Origem dos clientes. Deixe vazio para não perguntar.</p>
      <div className="field half"><label htmlFor="sources">Opções, uma por linha</label><textarea id="sources" rows={7} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar origens</button><button type="button" className="btn quiet" onClick={() => setText(DEFAULT_SOURCES.join('\n'))}>Voltar às originais</button></div>
    </form>
  );
}

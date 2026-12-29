import { Search as Icon, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { HIT_KINDS, HIT_LABEL, type HitKind, type SearchHit } from '../shared/domain.ts';
import { api } from './lib.ts';

const PATH: Record<HitKind, (id: number) => string> = { order: (id) => `/ordens/${id}`, customer: (id) => `/clientes/${id}`, estimate: (id) => `/orcamentos?id=${id}`, sale: (id) => `/vendas/${id}`, part: (id) => `/estoque?peca=${id}`, used: (id) => `/usados/${id}` };

/** Um campo para achar qualquer coisa. Abre pelo botão ou com Ctrl+K. */
export function GlobalSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<{ term: string; hits: SearchHit[]; failed?: boolean } | null>(null);
  const [current, setCurrent] = useState(0);
  const open = () => { if (document.querySelector('dialog[open]')) return; dialog.current?.showModal(); input.current?.select(); };
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); } };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const q = term.trim();
  useEffect(() => {
    if (!q) { setFound(null); return; }
    let latest = true;
    const timer = setTimeout(() => api<SearchHit[]>('GET', `/search?q=${encodeURIComponent(q)}`).then((hits) => ({ term: q, hits }), () => ({ term: q, hits: [], failed: true }))
      .then((result) => { if (latest) { setFound(result); setCurrent(0); } }), 180);
    return () => { latest = false; clearTimeout(timer); };
  }, [q]);
  const hits = q ? HIT_KINDS.flatMap((kind) => found?.hits.filter((h) => h.kind === kind) ?? []) : [];
  const go = (hit: SearchHit | undefined) => { if (!hit) return; dialog.current?.close(); setTerm(''); void navigate(PATH[hit.kind](hit.id)); };
  const move = (step: number) => { if (hits.length) { const next = (current + step + hits.length) % hits.length; setCurrent(next); document.getElementById(`hit-${next}`)?.scrollIntoView({ block: 'nearest' }); } };
  return (
    <>
      <button className="search-open" onClick={open} aria-keyshortcuts="Control+K"><Icon aria-hidden /><span>Buscar</span><kbd aria-hidden>Ctrl K</kbd></button>
      <dialog ref={dialog} className="finder" aria-label="Busca geral" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div className="finder-field"><Icon aria-hidden />
          <input ref={input} type="text" role="combobox" aria-label="Buscar em todo o sistema" aria-expanded={hits.length > 0} aria-controls="hits" aria-activedescendant={hits.length ? `hit-${current}` : undefined} autoComplete="off" maxLength={100}
            placeholder="Número, cliente, telefone, produto ou IMEI" value={term} onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter' && found?.term === q) go(hits[current]); }} />
          <button className="icon-btn" aria-label="Fechar busca" onClick={() => dialog.current?.close()}><X aria-hidden /></button></div>
        {hits.length > 0 ? <div id="hits" role="listbox" aria-label="Resultados">{HIT_KINDS.filter((kind) => hits.some((h) => h.kind === kind)).map((kind) => (
          <div key={kind} role="group" aria-labelledby={`hits-${kind}`}><h3 id={`hits-${kind}`}>{HIT_LABEL[kind]}</h3>
            {hits.map((h, i) => h.kind === kind && <button key={h.id} id={`hit-${i}`} role="option" tabIndex={-1} aria-selected={i === current} onMouseMove={() => setCurrent(i)} onClick={() => go(h)}><strong>{h.title}</strong><small>{h.detail}</small></button>)}</div>
        ))}</div> : <p className="muted" role="status">{!q ? 'Procura em ordens, clientes, vendas, peças e aparelhos usados.' : found?.failed ? 'Não foi possível buscar. Tente de novo.' : found?.term === q ? `Nada encontrado para “${q}”.` : 'Buscando…'}</p>}
      </dialog>
    </>
  );
}

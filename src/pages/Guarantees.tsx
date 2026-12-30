import { Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { WARRANTY_PAST_DAYS, WARRANTY_SOON_DAYS, WARRANTY_STATES, type WarrantyItem, type WarrantyList, type WarrantyState } from '../../shared/domain.ts';
import { api, daysSince, formatDate, osNumber, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead } from '../ui.tsx';

const LABEL: Record<WarrantyState, string> = { active: 'Valendo', soon: `Vencem em ${WARRANTY_SOON_DAYS} dias`, expired: 'Vencidas' };
const left = (w: WarrantyItem) => { const n = -daysSince(w.until); return n < 0 ? `venceu há ${-n} ${n === -1 ? 'dia' : 'dias'}` : n === 0 ? 'último dia' : `${n === 1 ? 'falta 1 dia' : `faltam ${n} dias`}`; };

/** Consulta rápida para quando o cliente volta dizendo que está na garantia. */
export function Guarantees() {
  const [state, setState] = useState<WarrantyState>('active');
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const timer = setTimeout(() => setQ(term.trim()), 250); return () => clearTimeout(timer); }, [term]);
  const path = `/warranties?state=${state}&q=${encodeURIComponent(q)}`;
  const { data, error, loading, reload, setData } = useGet<WarrantyList>(path);
  const more = useAction();
  return (
    <>
      <PageHead title="Garantias" subtitle="Consertos entregues e vendas do balcão que ainda têm garantia."><Link className="btn" to="/ordens">Ver ordens</Link></PageHead>
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar garantias" placeholder="Cliente, telefone, aparelho ou número" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
      <div className="filters">{WARRANTY_STATES.map((s) => <button key={s} aria-pressed={state === s} onClick={() => setState(s)}>{LABEL[s]} <b>{data?.counts[s] ?? 0}</b></button>)}</div>
      {state === 'expired' && <p className="muted">Só as que venceram nos últimos {WARRANTY_PAST_DAYS} dias.</p>}
      {!data ? <Loading error={error} retry={reload} /> : !data.items.length ? <Empty icon={<ShieldCheck />}><p>{q ? `Nada encontrado para “${q}”.` : 'Nenhuma garantia por aqui. Os prazos ficam em Ajustes, Loja.'}</p></Empty> : (
        <ul className="card team" aria-busy={loading}>{data.items.map((w) => {
          const to = w.kind === 'order' ? `/ordens/${w.id}` : `/vendas/${w.id}`;
          return (
            <li key={`${w.kind}${w.id}`}><div><strong>{w.description}</strong><small>{[w.customerName ?? 'Sem cliente', w.customerPhone].filter(Boolean).join(', ')}</small><small>{w.kind === 'order' ? 'Conserto entregue' : 'Venda'} em {formatDate(w.since)}</small></div>
              <span className="num">Até {formatDate(w.until)}<small className={state === 'expired' ? undefined : -daysSince(w.until) <= WARRANTY_SOON_DAYS ? 'late' : undefined}>{left(w)}</small></span>
              <Link className="btn" to={to}>{w.kind === 'order' ? 'Ordem' : 'Venda'} {osNumber(w.id)}</Link></li>);
        })}</ul>)}
      <Alert error={more.error} />
      {data?.hasMore && <button className="btn" disabled={more.busy || loading} onClick={() => more.run(async () => { const next = await api<WarrantyList>('GET', `${path}&offset=${data.items.length}`); setData({ ...next, items: [...data.items, ...next.items] }); })}>Carregar mais</button>}
    </>
  );
}

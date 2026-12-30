import { Tags } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { adjustPrice, money, parseMoney, type Part, plain, type PriceRule, ROUNDING_LABEL, ROUNDINGS, type Rounding } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, percentToInput, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead } from '../ui.tsx';

/** Lê "8", "8,5" ou "-10". */
const readShare = (text: string) => { const v = text.replace('%', '').trim(); const bps = parseMoney(v.replace(/^[-−]/, '')); return bps === null || bps > 100_000 ? null : /^[-−]/.test(v) ? -bps : bps; };

export function Prices() {
  const { can } = useSession();
  return can('prices') ? <PricesPage /> : <div className="empty"><p>Seu acesso não inclui mudar preços.</p></div>;
}
function PricesPage() {
  const navigate = useNavigate();
  const { data, error, reload } = useGet<Part[]>('/parts');
  const { busy, error: failed, run } = useAction();
  const [term, setTerm] = useState('');
  const [supplier, setSupplier] = useState('');
  const [base, setBase] = useState<PriceRule['base']>('price');
  const [share, setShare] = useState('');
  const [rounding, setRounding] = useState<Rounding>('ninety');
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  if (!data) return <><PageHead title="Reajustar preços" /><Loading error={error} retry={reload} /></>;
  const suppliers = [...new Set(data.filter((p) => p.active).map((p) => p.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const listed = data.filter((p) => p.active && (!supplier || p.supplier === supplier) && plain(`${p.name} ${p.sku} ${p.fits}`).includes(plain(term.trim())));
  const bps = readShare(share);
  const valid = bps !== null && bps > -10_000 && (base === 'cost' || bps !== 0);
  const next = (p: Part) => (valid ? adjustPrice(p, { base, bps, rounding }) : p.priceCents);
  const changes = listed.filter((p) => !skipped.has(p.id) && next(p) !== p.priceCents);
  const below = changes.filter((p) => next(p) < p.costCents);
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      if (!valid || !changes.length || !confirm(`Mudar o preço de ${changes.length} ${changes.length === 1 ? 'peça' : 'peças'}?`)) return;
      const rule = base === 'price' ? `${bps > 0 ? '+' : ''}${percentToInput(bps)}% sobre o preço` : `custo mais ${percentToInput(bps)}%`;
      void run(async () => { await api('PUT', '/parts/prices', { rule, items: changes.map((p) => ({ id: p.id, from: p.priceCents, to: next(p) })) }); void navigate('/estoque'); }, 'Preços reajustados');
    }}>
      <PageHead title="Reajustar preços" subtitle="Muda várias peças de uma vez. Orçamentos e vendas já feitos não mudam."><Link className="btn" to="/estoque">Voltar às peças</Link></PageHead>
      <section className="card stack">
        <div className="grid">
          <div className="field"><label htmlFor="base">Calcular a partir de</label><select id="base" value={base} onChange={(e) => setBase(e.target.value as PriceRule['base'])}><option value="price">Preço de hoje</option><option value="cost">Custo da peça</option></select></div>
          <div className="field"><label htmlFor="share">{base === 'price' ? 'Aumento em %' : 'Acréscimo sobre o custo em %'}</label><input id="share" inputMode="decimal" required value={share} onChange={(e) => setShare(e.target.value)} aria-invalid={share !== '' && !valid} aria-describedby="share-help" /><small id="share-help" className={share !== '' && !valid ? 'field-error' : undefined}>{share !== '' && !valid ? 'Use um percentual como 8 ou 12,5' : base === 'price' ? 'Use −10 para baixar 10%' : 'Com 100, o preço é o dobro do custo'}</small></div>
          <div className="field"><label htmlFor="rounding">Arredondamento</label><select id="rounding" value={rounding} onChange={(e) => setRounding(e.target.value as Rounding)}>{ROUNDINGS.map((r) => <option key={r} value={r}>{ROUNDING_LABEL[r]}</option>)}</select></div>
        </div>
        <div className="grid">
          <div className="field"><label htmlFor="filter">Só peças com</label><input id="filter" type="search" placeholder="Nome, código ou modelo" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
          {suppliers.length > 0 && <div className="field"><label htmlFor="supplier">Fornecedor</label><select id="supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">Todos</option>{suppliers.map((s) => <option key={s}>{s}</option>)}</select></div>}
        </div>
      </section>
      {listed.length ? <section className="card stack"><div className="split"><h2>{listed.length} {listed.length === 1 ? 'peça' : 'peças'}</h2><span className="muted" role="status">{valid ? `${changes.length} ${changes.length === 1 ? 'vai mudar' : 'vão mudar'}` : 'Informe o percentual para ver os preços novos'}</span></div>
        <div className="wide"><table className="lines prices"><thead><tr><th><span className="sr-only">Reajustar</span></th><th>Peça</th><th className="num">Custo</th><th className="num">Hoje</th><th className="num">Novo</th></tr></thead><tbody>{listed.map((p) => {
          const off = skipped.has(p.id);
          const to = off ? p.priceCents : next(p);
          return <tr key={p.id} className={off ? 'off' : undefined}><td><input type="checkbox" aria-label={`Reajustar ${p.name}`} checked={!off} onChange={() => setSkipped((all) => { const set = new Set(all); if (!set.delete(p.id)) set.add(p.id); return set; })} /></td>
            <td>{p.name}{p.supplier && <small>{p.supplier}</small>}</td><td className="num">{money(p.costCents)}</td><td className="num">{money(p.priceCents)}</td>
            <td className="num">{to === p.priceCents ? '–' : <strong className={to < p.costCents ? 'late' : undefined}>{money(to)}</strong>}{to !== p.priceCents && to < p.costCents && <small>abaixo do custo</small>}{base === 'cost' && !p.costCents && !off && <small>sem custo</small>}</td></tr>;
        })}</tbody></table></div>
        {below.length > 0 && <p className="note">{below.length === 1 ? '1 peça ficaria' : `${below.length} peças ficariam`} com o preço abaixo do custo.</p>}
        <Alert error={failed} />{failed?.status === 409 && <div><button type="button" className="btn" onClick={() => void reload()}>Atualizar preços</button></div>}
        <div><button className="btn primary" disabled={busy || !valid || !changes.length}>Reajustar {changes.length || ''} {changes.length === 1 ? 'preço' : 'preços'}</button></div></section> : <Empty icon={<Tags />}><p>Nenhuma peça com este filtro.</p></Empty>}
    </form>
  );
}

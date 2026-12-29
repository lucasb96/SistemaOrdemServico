import { type ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IDLE_DAYS, money, type ProfitReport, type ProfitRow } from '../../shared/domain.ts';
import { ago, today, useGet } from '../lib.ts';
import { Loading, PageHead } from '../ui.tsx';
import { AdminOnly } from './Finance.tsx';

export const Profit = () => <AdminOnly><ProfitPage /></AdminOnly>;
const percent = (r: ProfitRow) => (r.billedCents > 0 ? `${Math.round(((r.billedCents - r.costCents) / r.billedCents) * 100)}%` : '–');

function Ranking({ title, hint, rows, unit }: { title: string; hint: ReactNode; rows: ProfitRow[]; unit: [string, string] }) {
  const top = Math.max(1, ...rows.map((r) => r.billedCents - r.costCents));
  return (
    <section className="card stack"><h2>{title}</h2><p className="muted">{hint}</p>
      {rows.length ? <ol className="ranking">{rows.map((r) => { const profit = r.billedCents - r.costCents; return (
        <li key={r.name}><div className="split"><strong>{r.name}</strong><strong className={profit < 0 ? 'late' : undefined}>{money(profit)}</strong></div>
          <span className="bar" aria-hidden><i style={{ width: `${Math.max(0, (profit / top) * 100)}%` }} /></span>
          <small>{r.quantity} {r.quantity === 1 ? unit[0] : unit[1]}, {money(r.billedCents)} cobrados{r.costCents !== 0 && `, sobra de ${percent(r)}`}</small></li>); })}</ol> : <p>Nada neste período.</p>}
    </section>
  );
}

function ProfitPage() {
  const [params] = useSearchParams();
  const [range, setRange] = useState({ from: params.get('de') ?? `${today().slice(0, 8)}01`, to: params.get('ate') ?? today() });
  const { data, error, loading, reload } = useGet<ProfitReport>(`/admin/profit?from=${range.from}&to=${range.to}`);
  const idle = data?.idle.reduce((n, p) => n + p.quantity * p.costCents, 0) ?? 0;
  return (
    <>
      <PageHead title="O que dá mais lucro" subtitle="Até 20 de cada, do maior lucro para o menor.">{(['from', 'to'] as const).map((k) => (
        <div className="field" key={k}><label htmlFor={k}>{k === 'from' ? 'De' : 'Até'}</label><input id={k} type="date" value={range[k]} onChange={(e) => e.target.value && setRange({ ...range, [k]: e.target.value })} /></div>))}<Link className="btn end" to="/relatorios">Voltar aos relatórios</Link></PageHead>
      {!data ? <Loading error={error} retry={reload} /> : <div className="reports" aria-busy={loading}>
        <Ranking title="Serviços" hint="Mão de obra das ordens entregues." rows={data.services} unit={['vez', 'vezes']} />
        <Ranking title="Peças e produtos" hint="Usados em ordens entregues e vendidos no balcão, menos o custo." rows={data.products} unit={['unidade', 'unidades']} />
        <Ranking title="Marcas" hint="Ordens entregues, com serviço e peças, menos o custo das peças." rows={data.brands} unit={['ordem', 'ordens']} />
        <section className="card stack"><div className="split"><h2>Paradas no estoque</h2><strong className="total">{money(idle)}</strong></div>
          <p className="muted">Sem nenhuma saída há {IDLE_DAYS} dias ou mais, não importa o período escolhido. O valor é o custo.</p>
          {data.idle.length ? <ul className="team">{data.idle.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>{p.quantity} em estoque, {p.lastOut ? `última saída ${ago(p.lastOut)}` : 'nunca saiu'}</small></div><strong>{money(p.quantity * p.costCents)}</strong></li>)}</ul> : <p>Nenhuma peça parada.</p>}</section>
      </div>}
      <p className="muted">A taxa da maquininha, a comissão e as despesas da loja não entram aqui, porque não pertencem a um item. Elas estão no lucro do período, em Relatórios. O lucro de cada aparelho usado está em Usados.</p>
    </>
  );
}

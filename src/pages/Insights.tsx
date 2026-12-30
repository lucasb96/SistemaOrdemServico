import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { money, PROMISE_SHARE, type SourceReport, STATUS_LABEL, type TimeReport, type WarrantyReport } from '../../shared/domain.ts';
import { formatDate, osNumber, useGet } from '../lib.ts';
import { Empty, Loading, PageHead, StatusBadge, Tag } from '../ui.tsx';
import { Clock, Megaphone, ShieldCheck } from 'lucide-react';
import { AdminOnly, type Range, RangeFields, useRange } from './Finance.tsx';

const days = (n: number) => { const text = n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }); return n > 0 && n < 0.1 ? 'menos de 0,1 dia' : `${text} ${n >= 2 ? 'dias' : 'dia'}`; };
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '–');
const Head = ({ title, subtitle, range, onChange }: { title: string; subtitle: string; range: Range; onChange: (r: Range) => void }) => (
  <PageHead title={title} subtitle={subtitle}><RangeFields range={range} onChange={onChange} /><Link className="btn end" to={`/relatorios?de=${range.from}&ate=${range.to}`}>Voltar aos relatórios</Link></PageHead>
);
const Figure = ({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) => <div className="tile"><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;

export const Times = () => <AdminOnly><TimesPage /></AdminOnly>;
function TimesPage() {
  const [range, setRange] = useRange();
  const { data: t, error, loading, reload } = useGet<TimeReport>(`/admin/times?from=${range.from}&to=${range.to}`);
  const slowest = t?.stages.toSorted((a, b) => b.share - a.share)[0];
  return (
    <>
      <Head title="Tempo de conserto" subtitle="Quanto cada etapa demora, nas ordens entregues no período." range={range} onChange={setRange} />
      {!t ? <Loading error={error} retry={reload} /> : <div className="stack" aria-busy={loading}>
        {!t.delivered ? <Empty icon={<Clock />}><p>Nenhuma ordem entregue neste período.</p></Empty> : <>
          <div className="tiles"><Figure label="Ordens entregues" value={t.delivered} /><Figure label="Da entrada até ficar pronto" value={days(t.medianDays!)} hint="Metade fica pronta antes disso" />
            <Figure label="Prazo para prometer" value={days(t.promiseDays!)} hint={`${PROMISE_SHARE * 10} em cada 10 ficaram prontas nele`} />{slowest && <Figure label="Onde mais demora" value={STATUS_LABEL[slowest.status]} hint={`${percent(slowest.share, 1)} do tempo na loja`} />}</div>
          <div className="reports">
            <section className="card stack"><h2>Tempo em cada etapa</h2><p className="muted">Média das ordens que passaram por ela. Pronto conta até o cliente retirar.</p>
              <ol className="ranking">{t.stages.map((s) => <li key={s.status}><div className="split"><strong>{STATUS_LABEL[s.status]}</strong><strong>{days(s.averageDays)}</strong></div><span className="bar" aria-hidden><i style={{ width: `${s.share * 100}%` }} /></span><small>{percent(s.share, 1)} do tempo, {s.orders} {s.orders === 1 ? 'ordem' : 'ordens'}</small></li>)}</ol></section>
            <section className="card stack"><h2>Prazo por tipo de aparelho</h2><p className="muted">Com poucas ordens, o prazo ainda pode mudar bastante.</p>
              <table className="lines"><thead><tr><th>Tipo</th><th className="num">Normal</th><th className="num">Prometer</th></tr></thead><tbody>{t.devices.map((d) => <tr key={d.name}><td>{d.name}<small>{d.orders} {d.orders === 1 ? 'ordem' : 'ordens'}</small></td><td className="num">{days(d.medianDays)}</td><td className="num">{days(d.promiseDays)}</td></tr>)}</tbody></table></section></div></>}
        {t.stuck.length > 0 && <section className="card stack"><h2>Paradas há mais tempo agora</h2><p className="muted">Ordens em andamento sem mudar de etapa, não importa o período escolhido.</p>
          <ul className="team">{t.stuck.map((o) => <li key={o.id}><Link className="plain" to={`/ordens/${o.id}`}><Tag id={o.id} /></Link><div><strong>{o.device}</strong><small>{o.customerName}{o.technicianName && `, com ${o.technicianName}`}</small></div><StatusBadge status={o.status} /><strong>{days(o.days)}</strong></li>)}</ul></section>}
      </div>}
    </>
  );
}

export const Origins = () => <AdminOnly><OriginsPage /></AdminOnly>;
function OriginsPage() {
  const [range, setRange] = useRange();
  const { data: s, error, loading, reload } = useGet<SourceReport>(`/admin/sources?from=${range.from}&to=${range.to}`);
  const billed = s?.sources.reduce((n, x) => n + Math.max(0, x.billedCents), 0) ?? 0;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <>
      <Head title="Origem dos clientes" subtitle="Quanto cada forma de divulgação trouxe no período." range={range} onChange={setRange} />
      {!s ? <Loading error={error} retry={reload} /> : !s.sources.length ? <Empty icon={<Megaphone />}><p>Nenhum cliente novo, entrega ou venda com cliente neste período.</p></Empty> : <section className="card stack" aria-busy={loading}>
        <h2>Valor por origem</h2><p className="muted">Soma as ordens entregues e as vendas com cliente, já sem as devoluções. O cliente antigo conta na origem do cadastro dele.</p>
        <ol className="ranking">{s.sources.map((x) => <li key={x.name}><div className="split"><strong>{x.name}</strong><strong>{money(x.billedCents)}</strong></div><span className="bar" aria-hidden><i style={{ width: `${billed ? (Math.max(0, x.billedCents) / billed) * 100 : 0}%` }} /></span>
          <small>{[billed > 0 && `${percent(Math.max(0, x.billedCents), billed)} do valor`, count(x.customers, 'cliente novo', 'clientes novos'), count(x.orders, 'ordem entregue', 'ordens entregues'), count(x.sales, 'venda', 'vendas')].filter(Boolean).join(', ')}</small></li>)}</ol>
        {s.unknown > 0 && <p className="note">{s.unknown === 1 ? '1 cliente novo ficou' : `${s.unknown} clientes novos ficaram`} sem a origem. Pergunte ao abrir a ordem e escolha em “Como conheceu a loja”.</p>}</section>}
    </>
  );
}

export const Warranties = () => <AdminOnly><WarrantiesPage /></AdminOnly>;
function WarrantiesPage() {
  const [range, setRange] = useRange();
  const { data: w, error, loading, reload } = useGet<WarrantyReport>(`/admin/warranties?from=${range.from}&to=${range.to}`);
  const cost = w ? w.partsCents + w.outsourcedCents - w.recoveredCents - w.billedCents : 0;
  const Costs = ({ title, rows }: { title: string; rows: WarrantyReport['parts'] }) => <section className="card stack"><h2>{title}</h2>{rows.length ? <table className="lines"><tbody>{rows.map((p) => <tr key={p.name}><td>{p.name}<small>{p.quantity} {p.quantity === 1 ? 'unidade' : 'unidades'}</small></td><td className="num">{money(p.costCents)}</td></tr>)}</tbody></table> : <p className="muted">Nenhuma peça do estoque nos retornos.</p>}</section>;
  return (
    <>
      <Head title="Retornos em garantia" subtitle="Quanto custa refazer consertos, pelas garantias abertas no período." range={range} onChange={setRange} />
      {!w ? <Loading error={error} retry={reload} /> : !w.returns ? <Empty icon={<ShieldCheck />}><p>Nenhum aparelho voltou em garantia neste período.</p></Empty> : <div className="stack" aria-busy={loading}>
        <div className="tiles"><Figure label="Retornos" value={w.returns} hint={`${w.delivered} ${w.delivered === 1 ? 'conserto entregue' : 'consertos entregues'} no período`} /><Figure label="Gasto nos retornos" value={money(w.partsCents + w.outsourcedCents)} hint={w.outsourcedCents > 0 ? `${money(w.partsCents)} em peças e ${money(w.outsourcedCents)} em outras oficinas` : 'Só peças, pelo custo'} />
          <Figure label="Recuperado com fornecedores" value={money(w.recoveredCents)} /><Figure label={cost < 0 ? 'Sobrou' : 'Custou à loja'} value={money(Math.abs(cost))} hint={w.billedCents > 0 ? `Já descontados ${money(w.billedCents)} cobrados nos retornos` : 'Sem contar o tempo do técnico'} /></div>
        <div className="reports">
          <section className="card stack"><h2>Por técnico</h2><p className="muted">Conta para quem fez o primeiro conserto.</p><table className="lines"><tbody>{w.technicians.map((t, i) => <tr key={i}><td>{t.name}<small>{t.returns} {t.returns === 1 ? 'retorno' : 'retornos'}, {t.delivered} {t.delivered === 1 ? 'conserto entregue' : 'consertos entregues'}</small></td><td className="num">{money(t.costCents)}</td></tr>)}</tbody></table></section>
          <Costs title="Por peça" rows={w.parts} /><Costs title="Por fornecedor" rows={w.suppliers} /></div>
        <section className="card stack"><h2>Ordens</h2><ul className="team">{w.orders.map((o) => <li key={o.id}><Link className="plain" to={`/ordens/${o.id}`}><Tag id={o.id} /></Link><div><strong>{o.device}</strong><small>{o.reportedIssue}</small><small>Garantia da ordem <Link to={`/ordens/${o.originalId}`}>{osNumber(o.originalId)}</Link>, de {o.technician}, em {formatDate(o.createdAt)}</small></div><StatusBadge status={o.status} /><strong>{money(o.costCents)}</strong></li>)}</ul></section>
      </div>}
    </>
  );
}

import { HandCoins, Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { type CommissionDetail, type CommissionList, type CommissionPending, type Method, METHOD_LABEL, METHODS, money } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, formatDate, formatDateTime, osNumber, today, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead } from '../ui.tsx';
import { AdminOnly } from './Finance.tsx';

export const Commissions = () => <AdminOnly><CommissionsPage /></AdminOnly>;
export const CommissionReceipt = () => <AdminOnly><Statement /></AdminOnly>;

function CommissionsPage() {
  const [until, setUntil] = useState(today);
  const { data, error, reload } = useGet<CommissionList>(`/admin/commissions?until=${until}`);
  const { busy, error: failed, run } = useAction();
  return (
    <>
      <PageHead title="Comissões" subtitle="Feche o período de cada técnico e registre o pagamento."><div className="field"><label htmlFor="until">Entregas até</label><input id="until" type="date" max={today()} value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} /></div></PageHead>
      {!data || data.until !== until ? <Loading error={error} retry={reload} /> : <>
        {data.pending.length ? data.pending.map((p) => <Pending key={`${p.technicianId}-${p.totalCents}-${until}`} item={p} until={until} onPaid={reload} />)
          : <Empty icon={<HandCoins />}><p>Nenhuma comissão a pagar até {formatDate(until)}. O percentual de cada pessoa fica em Funcionários.</p><Link className="btn" to="/funcionarios">Abrir funcionários</Link></Empty>}
        {data.payments.length > 0 && <section className="card stack"><h2>Pagamentos</h2><ul className="team">{data.payments.map((p) => (
          <li key={p.id} className={p.voided ? 'voided' : undefined}><div><strong>{money(p.amountCents)}</strong> {p.name}<small>Entregas até {formatDate(p.until)}{!p.voided && `, ${p.count} ${p.count === 1 ? 'ordem' : 'ordens'}`}. {p.method ? METHOD_LABEL[p.method] : 'Pago fora do caixa'}, {formatDateTime(p.createdAt)}, {p.author}{p.voided && ', cancelado'}</small></div>
            {!p.voided && <div className="actions"><Link className="btn" to={`/comissoes/${p.id}/demonstrativo`} aria-label={`Imprimir demonstrativo de ${p.name}`}><Printer aria-hidden />Demonstrativo</Link>
              <button className="btn quiet danger" disabled={busy} aria-label={`Cancelar pagamento de ${p.name}`} onClick={() => { if (confirm(`Cancelar o pagamento de ${money(p.amountCents)}? A despesa sai do caixa e as ordens voltam para a lista.`)) void run(async () => { await api('POST', `/admin/commissions/${p.id}/void`); await reload(); }, 'Pagamento cancelado'); }}>Cancelar</button></div>}</li>
        ))}</ul></section>}
        <Alert error={failed} />
      </>}
    </>
  );
}

function Pending({ item, until, onPaid }: { item: CommissionPending; until: string; onPaid: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [method, setMethod] = useState<Method | 'none'>('pix');
  return (
    <section className="card stack">
      <div className="split"><h2>{item.name}</h2><strong className="total">{money(item.totalCents)}</strong></div>
      <details><summary>{item.orders.length} {item.orders.length === 1 ? 'ordem entregue' : 'ordens entregues'}, desde {formatDate(item.orders[0]!.deliveredAt)}</summary>
        <table className="lines"><thead><tr><th>Ordem</th><th className="num">Valor</th><th className="num">Comissão</th></tr></thead><tbody>{item.orders.map((o) => (
          <tr key={o.id}><td><Link to={`/ordens/${o.id}`}>{osNumber(o.id)}</Link>, {o.device}<small>{formatDate(o.deliveredAt)}</small></td><td className="num">{money(o.billedCents)}</td><td className="num">{money(o.commissionCents)}</td></tr>))}</tbody></table></details>
      <div className="next"><div className="field"><label htmlFor={`pay-${item.technicianId}`}>Pagar com</label><select id={`pay-${item.technicianId}`} value={method} onChange={(e) => setMethod(e.target.value as Method | 'none')}>{METHODS.filter((m) => m === 'cash' || m === 'pix').map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}<option value="none">Já foi paga, não lançar no caixa</option></select></div>
        <button className="btn primary" disabled={busy} onClick={() => {
          if (confirm(method === 'none' ? `Marcar ${money(item.totalCents)} de ${item.name} como já pagos?` : `Pagar ${money(item.totalCents)} a ${item.name}? O valor sai do caixa de hoje.`))
            void run(async () => { await api('POST', '/admin/commissions', { technicianId: item.technicianId, until, method: method === 'none' ? null : method, totalCents: item.totalCents }); await onPaid(); }, 'Comissão registrada');
        }}>{method === 'none' ? 'Marcar como paga' : `Pagar ${money(item.totalCents)}`}</button></div>
      <Alert error={error} />
    </section>
  );
}

function Statement() {
  const { id } = useParams();
  const { shop } = useSession();
  const { data: p, error, reload } = useGet<CommissionDetail>(`/admin/commissions/${id}`);
  if (!p) return <Loading error={error} retry={reload} />;
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to="/comissoes">Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <header className="split"><div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div><div className="num"><h1>Comissão</h1><p>{formatDate(p.day)}</p></div></header>
      {p.voided && <p><strong>PAGAMENTO CANCELADO</strong></p>}
      <dl><div><dt>Técnico</dt><dd>{p.name}</dd></div><div><dt>Entregas até</dt><dd>{formatDate(p.until)}</dd></div><div><dt>Forma</dt><dd>{p.method ? METHOD_LABEL[p.method] : 'Paga fora do caixa'}</dd></div></dl>
      <table className="lines"><thead><tr><th>Ordem</th><th className="num">Valor</th><th className="num">Comissão</th></tr></thead>
        <tbody>{p.orders.map((o) => <tr key={o.id}><td>{osNumber(o.id)}, {o.device}<small>Entregue em {formatDate(o.deliveredAt)}</small></td><td className="num">{money(o.billedCents)}</td><td className="num">{money(o.commissionCents)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Total</th><td className="num">{money(p.amountCents)}</td></tr></tfoot></table>
      <p>Recebi o valor acima, referente às comissões das ordens listadas.</p>
      <div className="signatures"><span>{p.name}</span><span>{shop.name}</span></div>
    </div>
  );
}

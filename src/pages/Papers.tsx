import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { type OrderDetail, orderTotal, STAGE_LABEL, type TechReport, VERDICT_LABEL, VERDICTS, warrantyTerms } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, deviceName, formatDate, formValues, money, osNumber, useAction, useGet } from '../lib.ts';
import { Alert, Area, Letterhead, Loading } from '../ui.tsx';
import { checklistTitle, ChecklistView } from './Checklist.tsx';
import { ReadyText } from './ReadyText.tsx';

const Data = ({ rows }: { rows: [string, string | null][] }) => <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
const deviceRows = (o: OrderDetail): [string, string][] => [['Cliente', o.customer.name], ['CPF ou CNPJ', o.customer.document], ['Aparelho', `${o.deviceType} ${deviceName(o)}`], ['Série ou IMEI', o.serial]];
const PrintButton = () => <button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button>;

/** Termo entregue junto com o aparelho consertado. */
export function WarrantyTerm() {
  const { id } = useParams();
  const { shop } = useSession();
  const { data: o, error, reload } = useGet<OrderDetail>(`/orders/${id}`);
  if (!o) return <Loading error={error} retry={reload} />;
  if (!o.warrantyUntil || !o.deliveredAt) return <div className="empty"><p>O termo fica disponível depois da entrega de um conserto com garantia.</p><Link className="btn" to={`/ordens/${id}`}>Voltar para a ordem</Link></div>;
  const items = o.items.filter((i) => i.chosen);
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to={`/ordens/${o.id}`}>Voltar</Link><PrintButton /></div>
      <Letterhead><div className="num"><h1>Termo de garantia</h1><p>Ordem {osNumber(o.id)}</p></div></Letterhead>
      <Data rows={[...deviceRows(o), ['Entregue em', formatDate(o.deliveredAt)], ['Garantia até', formatDate(o.warrantyUntil)]]} />
      {items.length > 0 && <section className="stack"><h2>Coberto por esta garantia</h2><table className="lines"><tbody>{items.map((i) => <tr key={i.id}><td>{i.description}</td><td className="num">{i.kind === 'part' ? 'Peça' : 'Serviço'}{i.quantity > 1 && `, ${i.quantity} unidades`}</td></tr>)}</tbody></table>
        {orderTotal(o) > 0 && <p>Valor do conserto: {money(orderTotal(o))}.</p>}</section>}
      <section className="stack"><h2>Condições</h2><p className="terms">{warrantyTerms(shop)}</p></section>
      <div className="signatures"><span>{o.customer.name}</span><span>{shop.name}</span></div>
    </div>
  );
}

/** Laudo para seguro, empresa ou o próprio cliente. A equipe escreve aqui mesmo e imprime. */
export function TechnicalReport() {
  const { id } = useParams();
  const { data: o, error, reload, setData } = useGet<OrderDetail>(`/orders/${id}`);
  const [editing, setEditing] = useState(false);
  const [photos, setPhotos] = useState(true);
  if (!o) return <Loading error={error} retry={reload} />;
  const r = o.report;
  const shown = o.photos.slice(0, 6);
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to={`/ordens/${o.id}`}>Voltar</Link>{r && !editing && <><PrintButton /><button className="btn" onClick={() => setEditing(true)}>Alterar laudo</button></>}
        {r && !editing && o.photos.length > 0 && <label className="check"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} />Incluir fotos</label>}</div>
      <Letterhead><div className="num"><h1>Laudo técnico</h1><p>Ordem {osNumber(o.id)}{r && `, ${formatDate(r.day)}`}</p></div></Letterhead>
      <Data rows={[...deviceRows(o), ['Recebido em', formatDate(o.createdAt)], ['Estado na entrada', o.condition], ['Defeito relatado', o.reportedIssue], ['Diagnóstico', o.diagnosis]]} />
      {(o.checklist || o.checklistOut) && <section className="stack"><h2>{checklistTitle(o)}</h2><ChecklistView value={o.checklist} out={o.checklistOut} /></section>}
      {!r || editing ? <ReportForm order={o} report={r} onSaved={(next) => { setData(next); setEditing(false); }} onClose={r ? () => setEditing(false) : undefined} /> : <>
        <section className="stack"><h2>Análise</h2><p className="pre">{r.text}</p>{r.verdict && <p><strong>Conclusão: {VERDICT_LABEL[r.verdict].toLowerCase()}.</strong></p>}</section>
        {photos && shown.length > 0 && <section className="stack"><h2>Fotos</h2><div className="report-photos">{shown.map((p) => <figure key={p.id}><img src={`/api/orders/${o.id}/photos/${p.id}`} alt={`Foto da ${STAGE_LABEL[p.stage].toLowerCase()}`} /><figcaption>{STAGE_LABEL[p.stage]}, {formatDate(p.createdAt)}</figcaption></figure>)}</div></section>}
        <div className="signatures one"><span>{r.author}, responsável pelo laudo</span></div></>}
    </div>
  );
}
function ReportForm({ order, report, onSaved, onClose }: { order: OrderDetail; report: TechReport | null; onSaved: (order: OrderDetail) => void; onClose?: (() => void) | undefined }) {
  const { busy, error, run } = useAction();
  return (
    <form className="stack no-print" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => onSaved(await api('PUT', `/orders/${order.id}/report`, values)), 'Laudo salvo'); }}>
      <Area label="Análise" name="text" rows={8} required maxLength={4000} defaultValue={report?.text} hint="O que foi examinado, o que foi encontrado e a causa provável" error={error} />
      <ReadyText kind="report" name="text" label="o laudo" />
      <div className="field half"><label htmlFor="verdict">Conclusão</label><select id="verdict" name="verdict" defaultValue={report?.verdict ?? ''}><option value="">Sem conclusão pronta</option>{VERDICTS.map((v) => <option key={v} value={v}>{VERDICT_LABEL[v]}</option>)}</select></div>
      <p className="muted">O defeito, o diagnóstico e a verificação da ordem já entram no laudo. Ele não aparece no link do cliente.</p>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar laudo</button>{onClose && <button type="button" className="btn" onClick={onClose}>Descartar</button>}</div>
    </form>
  );
}

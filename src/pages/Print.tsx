import { Link, useParams } from 'react-router';
import { type OrderDetail, STATUS_LABEL } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { deviceName, feeText, formatDate, money, osNumber, useGet } from '../lib.ts';
import { Loading } from '../ui.tsx';
import { checklistTitle, ChecklistView } from './Checklist.tsx';
import { ItemList } from './Order.tsx';
import { balanceOf, paidOf } from './Payments.tsx';
import { SignatureLines } from './Sign.tsx';

export function Print() {
  const { id } = useParams();
  const { shop } = useSession();
  const { data: o, error, reload } = useGet<OrderDetail>(`/orders/${id}`);
  if (!o) return <Loading error={error} retry={reload} />;
  const rows = [['Cliente', `${o.customer.name}, ${o.customer.phone}`], ['CPF ou CNPJ', o.customer.document], ['Aparelho', `${o.deviceType} ${deviceName(o)}`],
    ['Série ou IMEI', o.serial], ['Estado', o.condition], ['Acessórios', o.accessories], ['Defeito relatado', o.reportedIssue], ['Diagnóstico', o.diagnosis],
    ['Previsão', o.dueDate ? formatDate(o.dueDate) : ''], ['Situação', STATUS_LABEL[o.status]]];
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to={`/ordens/${o.id}`}>Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <header className="split"><div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div>
        <div className="num"><h1>OS {osNumber(o.id)}</h1><p>{formatDate(o.createdAt)}</p></div></header>
      <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {(o.checklist || o.checklistOut) && <section className="stack"><h2>{checklistTitle(o)}</h2><ChecklistView value={o.checklist} out={o.checklistOut} /></section>}
      {o.items.length > 0 && <ItemList order={o} chosenOnly={o.quoteStatus === 'approved' || o.status === 'delivered'} />}
      {o.status !== 'canceled' && feeText(o) && <p>{feeText(o)}</p>}
      {paidOf(o) > 0 && <p>Pago: {money(paidOf(o))}. {balanceOf(o) < 0 ? 'A devolver' : 'Falta'}: {money(Math.abs(balanceOf(o)))}.</p>}
      {o.warrantyUntil ? <p>Garantia do serviço até {formatDate(o.warrantyUntil)}.</p>
        : o.status !== 'delivered' && shop.warrantyDays > 0 && <p>Garantia do serviço: {shop.warrantyDays} dias a partir da entrega.</p>}
      {shop.terms && <p className="terms">{shop.terms}</p>}
      <SignatureLines order={o} />
    </div>
  );
}

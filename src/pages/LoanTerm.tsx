import { Link, useParams } from 'react-router';
import type { Loan, OrderDetail } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, deviceName, formatDate, formatDateTime, formValues, osNumber, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading } from '../ui.tsx';
import { useSignature } from './Sign.tsx';

/** Termo do aparelho reserva: assina na tela ou imprime para assinar no papel. */
export function LoanTerm() {
  const { id } = useParams();
  const { data: l, error, reload } = useGet<Loan>(`/loans/${id}`);
  if (!l) return <Loading error={error} retry={reload} />;
  return <Term loan={l} onSigned={reload} />;
}
function Term({ loan: l, onSigned }: { loan: Loan; onSigned: () => Promise<void> }) {
  const { shop } = useSession();
  const { data: o, error: failed, reload } = useGet<OrderDetail>(`/orders/${l.orderId}`);
  const { busy, error, run } = useAction();
  const signature = useSignature();
  if (!o) return <Loading error={failed} retry={reload} />;
  const rows = [['Cliente', `${o.customer.name}, ${o.customer.phone}`], ['CPF ou CNPJ', o.customer.document], ['Aparelho emprestado', l.loanerName], ['Série ou IMEI', l.serial], ['Estado', l.condition], ['Acessórios', l.accessories],
    ['Aparelho em conserto', `${o.deviceType} ${deviceName(o)}, ordem ${osNumber(o.id)}`], ['Emprestado em', formatDate(l.day)], ['Devolver em', l.due ? formatDate(l.due) : 'Na retirada do aparelho consertado'], ['Devolvido em', l.returnedDay ? formatDate(l.returnedDay) : '']];
  return (
    <div className="sheet sign">
      <div className="actions no-print"><Link className="btn" to={`/ordens/${l.orderId}`}>Voltar</Link><button className="btn" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <header className="split"><div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div><h1>Termo de empréstimo</h1></header>
      <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>Recebi da loja o aparelho descrito acima, por empréstimo e sem custo, para usar enquanto o meu está em conserto. Vou devolvê-lo na data combinada ou na retirada do meu aparelho, com os acessórios e no mesmo estado, salvo o desgaste normal do uso. Se houver perda, roubo ou dano, combinarei com a loja o conserto ou o valor do aparelho. Antes de devolver, vou retirar minhas contas e meus dados.</p>
      {l.signedAt ? <div className="signatures signed"><div><img src={`/api/loans/${l.id}/signature`} alt={`Assinatura de ${l.signedName}`} /><span>{l.signedName}, {formatDateTime(l.signedAt)}</span></div><div><span>Responsável pela loja</span></div></div> : <>
        {!l.returnedDay && <form className="stack no-print" onSubmit={(e) => { e.preventDefault(); const { name } = formValues(e.currentTarget); void run(async () => { await api('POST', `/loans/${l.id}/signature`, { name, image: signature.read() }); await onSigned(); }, 'Termo assinado'); }}>
          <Field label="Nome de quem assina" name="name" required maxLength={120} autoComplete="off" defaultValue={o.customer.name} error={error} />
          {signature.pad('Li e concordo com este termo.')}
          <Alert error={error} />
          <div className="actions"><button className="btn primary big" disabled={busy}>Confirmar assinatura</button><button type="button" className="btn big" onClick={signature.clear}>Limpar</button></div></form>}
        <div className="signatures only-print"><span>{o.customer.name}</span><span>Responsável pela loja</span></div></>}
    </div>
  );
}

import { useState } from 'react';
import { dueCents, methodText, money, type OrderDetail, orderPix, orderTotal, signedCents } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { MessageCircle, Receipt } from 'lucide-react';
import { Link } from 'react-router';
import { api, centsToInput, formatDateTime, formValues, osNumber, parseMoney, paymentText, readMoney, today, useAction, whatsappUrl } from '../lib.ts';
import { PixBox } from '../Qr.tsx';
import { Alert, Field } from '../ui.tsx';
import { CASH, PayMethod } from './PayMethod.tsx';

export const paidOf = (o: OrderDetail) => o.payments.reduce((sum, p) => sum + signedCents(p), 0);
export const balanceOf = (o: OrderDetail) => dueCents(o, orderTotal(o)) - paidOf(o);

export function Payments({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { busy, error, run } = useAction();
  const [pay, setPay] = useState(CASH);
  const [typed, setTyped] = useState<string | null>(null);
  const paid = paidOf(order);
  const balance = balanceOf(order);
  const { shop, can } = useSession();
  const pix = orderPix(shop, order.id, balance);
  return (
    <section className="card stack">
      <h2>Pagamentos</h2>
      <dl className="sums">
        <div><dt>Pago</dt><dd>{money(paid)}</dd></div>
        <div><dt>{balance < 0 ? 'A devolver' : 'Falta receber'}</dt><dd className={balance < 0 ? 'late' : undefined}>{money(Math.abs(balance))}</dd></div>
      </dl>
      {order.invoiceId ? <p className="note">Esta ordem está na <Link to={`/faturas/${order.invoiceId}`}>fatura {osNumber(order.invoiceId)}</Link>. Receba por lá para dar baixa em tudo de uma vez.</p>
        : order.customer.billingDays != null && balance > 0 && <p className="note">Este cliente paga por fatura. Depois da entrega, a ordem entra em <Link to="/empresas">Empresas</Link>.</p>}
      {order.payments.length > 0 && <ul className="team">{order.payments.map((p) => (
        <li key={p.id} className={p.voided ? 'voided' : undefined}>
          <div><strong>{p.kind === 'refund' && 'Devolução de '}{money(p.amountCents)}</strong><small>{methodText(p)}, {formatDateTime(p.createdAt)}, {p.author}{p.voided && ', estornado'}</small></div>
          {!p.voided && <><Link className="icon-btn" to={`/ordens/${order.id}/recibo/${p.id}`} aria-label={`Imprimir recibo de ${money(p.amountCents)}`} title="Imprimir recibo"><Receipt aria-hidden /></Link>
            <a className="icon-btn" target="_blank" rel="noreferrer" href={whatsappUrl(order.customer.phone, paymentText(shop, order, p))} aria-label={`Enviar recibo de ${money(p.amountCents)} pelo WhatsApp`} title="Enviar recibo pelo WhatsApp"><MessageCircle aria-hidden /></a></>}
          {!p.voided && p.day === today() && can('refund') && <button className="btn" disabled={busy} aria-label={`Estornar ${money(p.amountCents)}`}
            onClick={() => { if (confirm('Estornar este lançamento? Use só para corrigir um erro.')) void run(async () => onChange(await api('POST', `/orders/${order.id}/payments/${p.id}/void`)), 'Lançamento estornado'); }}>Estornar</button>}
        </li>
      ))}</ul>}
      {balance <= 0 && (paid <= 0 || !can('refund')) ? <p className="muted">{paid > 0 ? 'Nada a receber.' : 'Para receber, salve antes os itens do orçamento.'}</p> : (
        <form className="stack" key={order.payments.length} onSubmit={(e) => {
          e.preventDefault();
          const values = formValues(e.currentTarget);
          const kind = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'refund' ? 'refund' : 'payment';
          void run(async () => onChange(await api('POST', `/orders/${order.id}/payments`, { kind, ...pay, amountCents: readMoney(values, 'amountCents') })), kind === 'refund' ? 'Devolução registrada' : 'Pagamento registrado').then((ok) => { if (ok) { setPay(CASH); setTyped(null); } });
        }}>
          <div className="grid">
            <Field label="Valor em reais" name="amountCents" inputMode="decimal" required placeholder="0,00" value={typed ?? (balance > 0 ? centsToInput(balance) : '')} onChange={(e) => setTyped(e.target.value)} error={error} />
            <PayMethod id="pay-method" value={pay} onChange={setPay} cents={parseMoney(typed ?? '') ?? Math.max(0, balance)} />
          </div>
          <div className="actions">
            {balance > 0 && <button className="btn primary" value="payment" disabled={busy}>Registrar pagamento</button>}
            {paid > 0 && can('refund') && <button className="btn" value="refund" disabled={busy}>Registrar devolução</button>}
          </div>
        </form>
      )}
      {pix && <details><summary>Mostrar Pix para o cliente pagar aqui</summary>
        <PixBox code={pix} cents={balance} />
        <p className="muted">Confira o recebimento no aplicativo do banco e registre o pagamento acima. O sistema não é avisado pelo banco.</p></details>}
      <Alert error={error} />
    </section>
  );
}

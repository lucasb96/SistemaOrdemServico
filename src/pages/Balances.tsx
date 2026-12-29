import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import type { OpenBalance } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, deviceName, money, orderMessage, useGet, whatsappUrl } from '../lib.ts';
import { Loading, Tag } from '../ui.tsx';

export function Balances() {
  const { data, error, reload } = useGet<OpenBalance[]>('/balances');
  const owed = data?.filter((o) => o.balanceCents > 0) ?? [];
  const refunds = data?.filter((o) => o.balanceCents < 0) ?? [];
  return (
    <>
      <div className="page-head"><h1>A receber</h1></div>
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <div className="empty"><p>Nenhum aparelho entregue ficou com valor em aberto.</p></div> : <>
        {owed.length > 0 && <List title="Clientes que devem" orders={owed} hint="Aparelhos já entregues com saldo em aberto, os mais antigos primeiro. Abra a ordem para registrar o pagamento." />}
        {refunds.length > 0 && <List title="A devolver aos clientes" orders={refunds} hint="Ordens canceladas ou entregues em que foi pago mais do que o devido. Abra a ordem para registrar a devolução." />}
      </>}
    </>
  );
}

function List({ title, hint, orders }: { title: string; hint: string; orders: OpenBalance[] }) {
  const { shop } = useSession();
  return (
    <section className="card stack">
      <div className="split"><h2>{title}</h2><strong className="total">{money(orders.reduce((n, o) => n + Math.abs(o.balanceCents), 0))}</strong></div>
      <p className="muted">{hint}</p>
      <ul className="team balances">{orders.map((o) => (
        <li key={o.id}>
          <Link className="plain" to={`/ordens/${o.id}`}><Tag id={o.id} /></Link>
          <div><Link className="plain" to={`/ordens/${o.id}`}><strong>{o.customerName}</strong></Link><small>{deviceName(o)}, {o.status === 'canceled' ? 'cancelada' : 'entregue'} {ago(o.closedAt)}. {o.customerPhone}</small></div>
          <strong className="total">{money(Math.abs(o.balanceCents))}</strong>
          {o.balanceCents > 0 && <a className="btn" href={whatsappUrl(o.customerPhone, orderMessage(shop, o, 'debt', o.balanceCents))} target="_blank" rel="noreferrer" aria-label={`Cobrar ${o.customerName} no WhatsApp`}><MessageCircle aria-hidden />Cobrar</a>}
        </li>
      ))}</ul>
    </section>
  );
}

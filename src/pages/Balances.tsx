import { Banknote } from 'lucide-react';
import { Link } from 'react-router';
import type { OpenBalance } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, deviceName, money, useGet } from '../lib.ts';
import { Empty, Loading, PageHead, Tag, WhatsApp } from '../ui.tsx';

export function Balances() {
  const { data, error, reload } = useGet<OpenBalance[]>('/balances');
  const owed = data?.filter((o) => o.balanceCents > 0) ?? [];
  const refunds = data?.filter((o) => o.balanceCents < 0) ?? [];
  return (
    <>
      <PageHead title="A receber" subtitle="Aparelhos entregues com pagamento em aberto." />
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <Empty icon={<Banknote />}><p>Nenhum aparelho entregue ficou com valor em aberto.</p></Empty> : <>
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
          {o.balanceCents > 0 && <WhatsApp shop={shop} order={o} kind="debt" cents={o.balanceCents} label="Cobrar" name={`Cobrar ${o.customerName} no WhatsApp`} />}
        </li>
      ))}</ul>
    </section>
  );
}

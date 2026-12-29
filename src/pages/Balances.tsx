import { Banknote, MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import type { OpenBalance, OpenInstallment } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, daysSince, deviceName, formatDate, installmentMessage, money, osNumber, today, useGet, whatsappUrl } from '../lib.ts';
import { Empty, Loading, PageHead, Tag, WhatsApp } from '../ui.tsx';

export function InstallmentWhatsApp({ item, label, primary, onSent }: { item: OpenInstallment; label: string; primary?: boolean; onSent: () => unknown }) {
  const { shop } = useSession();
  return <a className={primary ? 'btn primary' : 'btn'} target="_blank" rel="noreferrer" aria-label={`Cobrar ${item.customerName} no WhatsApp`} href={whatsappUrl(item.customerPhone, installmentMessage(shop, item))}
    onClick={() => void api('POST', `/sales/${item.saleId}/notices`).then(onSent, () => undefined)}><MessageCircle aria-hidden />{label}</a>;
}

export function Balances() {
  const { data, error, reload } = useGet<OpenBalance[]>('/balances');
  const installments = useGet<OpenInstallment[]>('/installments');
  const owed = data?.filter((o) => o.balanceCents > 0 && !o.billed) ?? [];
  const billed = data?.filter((o) => o.balanceCents > 0 && o.billed).reduce((n, o) => n + o.balanceCents, 0) ?? 0;
  const refunds = data?.filter((o) => o.balanceCents < 0) ?? [];
  const day = today();
  const late = installments.data?.filter((i) => i.due < day) ?? [];
  const next = installments.data?.filter((i) => i.due >= day) ?? [];
  const failed = error ?? installments.error;
  return (
    <>
      <PageHead title="A receber" subtitle="Aparelhos entregues com pagamento em aberto e parcelas de vendas a prazo." />
      {!data || !installments.data ? <Loading error={failed} retry={() => { void reload(); void installments.reload(); }} /> : !data.length && !installments.data.length ? <Empty icon={<Banknote />}><p>Nada em aberto: todo aparelho entregue foi pago e não há parcelas a vencer.</p></Empty> : <>
        {billed > 0 && <div className="note split"><p>Empresas que pagam por fatura devem {money(billed)}. A cobrança delas é feita à parte.</p><Link className="btn" to="/empresas">Ver empresas</Link></div>}
        {late.length > 0 && <Installments title="Parcelas vencidas" items={late} onSent={installments.reload} />}
        {owed.length > 0 && <List title="Clientes que devem" orders={owed} hint="Aparelhos já entregues com saldo em aberto, os mais antigos primeiro. Abra a ordem para registrar o pagamento." />}
        {next.length > 0 && <Installments title="Próximas parcelas" items={next} onSent={installments.reload} />}
        {refunds.length > 0 && <List title="A devolver aos clientes" orders={refunds} hint="Ordens canceladas ou entregues em que foi pago mais do que o devido. Abra a ordem para registrar a devolução." />}
      </>}
    </>
  );
}

function Installments({ title, items, onSent }: { title: string; items: OpenInstallment[]; onSent: () => unknown }) {
  return (
    <section className="card stack">
      <div className="split"><h2>{title}</h2><strong className="total">{money(items.reduce((n, i) => n + i.openCents, 0))}</strong></div>
      <p className="muted">Abra a venda para registrar o recebimento ou combinar outra data.</p>
      <ul className="team balances">{items.map((i) => (
        <li key={i.id}><Link className="plain" to={`/vendas/${i.saleId}`}><strong>Venda {osNumber(i.saleId)}</strong></Link>
          <div><Link className="plain" to={`/vendas/${i.saleId}`}><strong>{i.customerName}</strong></Link><small>Parcela {i.number} de {i.count}, {i.due < today() ? `venceu em ${formatDate(i.due)}, ${ago(i.due)}` : daysSince(i.due) === 0 ? 'vence hoje' : `vence em ${formatDate(i.due)}`}. {i.customerPhone}</small>
            {i.lastNotice && <small>Último aviso {ago(i.lastNotice)}</small>}</div>
          <strong className="total">{money(i.openCents)}</strong>
          {i.due <= today() && <InstallmentWhatsApp item={i} label="Cobrar" onSent={onSent} />}</li>
      ))}</ul>
    </section>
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

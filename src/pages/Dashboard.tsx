import { MessageCircle, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { type Dashboard as Data, type DashboardOrder, type DashboardPart, QUOTE_WAIT_DAYS } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, deviceName, formatDate, isLate, money, orderMessage, today, useGet, whatsappUrl } from '../lib.ts';
import { Loading, StatusBadge, Tag } from '../ui.tsx';

export function Dashboard() {
  const { data, error, reload } = useGet<Data>('/dashboard');
  const { needsRecovery } = useSession();
  const groups: { key: 'late' | 'today' | 'waiting' | 'ready'; title: string; detail: (o: DashboardOrder) => string; hint?: string }[] = [
    { key: 'late', title: 'Atrasadas', detail: (o) => `Previsão era ${formatDate(o.since)}, ${ago(o.since)}` },
    { key: 'today', title: 'Para entregar hoje', detail: () => 'Previsão para hoje' },
    { key: 'waiting', title: 'Orçamentos sem resposta', detail: (o) => `Enviado ${ago(o.since)}`, hint: `Aparecem depois de ${QUOTE_WAIT_DAYS} dias sem resposta` },
    { key: 'ready', title: 'Prontas para retirada', detail: (o) => `Pronta ${ago(o.since)}` },
  ];
  const nothing = data && !data.lowParts.length && !data.parts.length && !data.debts.count && groups.every((g) => !data[g.key].length);
  return (
    <>
      <div className="page-head"><h1>Painel do dia</h1><div className="actions"><Link className="btn" to="/vendas">Venda de balcão</Link><Link className="btn primary" to="/ordens/nova"><Plus aria-hidden />Nova ordem</Link></div></div>
      {needsRecovery && <div className="note split"><p>Gere um código de recuperação. Sem ele, esquecer a senha pode deixar a loja sem acesso de administrador.</p><Link className="btn" to="/ajustes#recuperacao">Abrir Ajustes</Link></div>}
      {!data ? <Loading error={error} retry={reload} /> : nothing ? <div className="empty"><p>Nada pendente: sem atrasos, orçamentos parados, retiradas, valores a receber ou peças em falta.</p><Link className="btn" to="/ordens">Ver ordens</Link></div> : (
        <div className="reports">
          {groups.filter((g) => data[g.key].length).map((g) => (
            <section key={g.key} className="card stack"><div className="split"><h2>{g.title}</h2><strong className={g.key === 'late' ? 'total late' : 'total'}>{data[g.key].length === 50 ? '50+' : data[g.key].length}</strong></div>
              {g.hint && <p className="muted">{g.hint}.</p>}
              <ul className="team">{data[g.key].map((o) => <Row key={o.id} order={o} detail={g.detail(o)} showStatus={g.key === 'late' || g.key === 'today'} />)}</ul></section>
          ))}
          {data.parts.length > 0 && <section className="card stack"><div className="split"><h2>Aguardando peça</h2><strong className="total">{data.parts.length === 50 ? '50+' : data.parts.length}</strong></div>
            <ul className="team">{data.parts.map((o) => <Row key={o.id} order={o} detail={partDetail(o)} late={o.since !== null && o.since < today()} />)}</ul></section>}
          {data.debts.count > 0 && <section className="card stack"><div className="split"><h2>A receber</h2><strong className="total">{money(data.debts.cents)}</strong></div>
            <p>{data.debts.count === 1 ? '1 aparelho entregue ficou' : `${data.debts.count} aparelhos entregues ficaram`} com valor em aberto.</p>
            <div><Link className="btn" to="/receber">Ver quem deve</Link></div></section>}
          {data.lowParts.length > 0 && <section className="card stack"><div className="split"><h2>Peças para repor</h2><strong className="total">{data.lowParts.length === 50 ? '50+' : data.lowParts.length}</strong></div>
            <ul className="team">{data.lowParts.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>Avisar quando chegar a {p.minQuantity}</small></div><span>{p.quantity === 0 ? 'Acabou' : `Restam ${p.quantity}`}</span></li>)}</ul>
            <div><Link className="btn" to="/estoque">Abrir estoque</Link></div></section>}
        </div>
      )}
    </>
  );
}

function partDetail(o: DashboardPart) {
  const arrival = !o.since ? 'Sem previsão de chegada' : o.since < today() ? `Deveria ter chegado em ${formatDate(o.since)}` : o.since === today() ? 'Chega hoje' : `Chega em ${formatDate(o.since)}`;
  return [[o.partDescription, o.partSupplier].filter(Boolean).join(', de '), arrival, isLate(o) && `Entrega ao cliente era ${formatDate(o.dueDate!)}`].filter(Boolean).join('. ');
}

function Row({ order, detail, showStatus, late }: { order: Omit<DashboardOrder, 'since'>; detail: string; showStatus?: boolean; late?: boolean }) {
  const { shop } = useSession();
  return (
    <li>
      <Link className="plain" to={`/ordens/${order.id}`}><Tag id={order.id} /></Link>
      <div><Link className="plain" to={`/ordens/${order.id}`}><strong>{deviceName(order)}</strong></Link><small>{order.customerName}</small><small className={late ? 'field-error' : undefined}>{detail}.</small>{showStatus && <StatusBadge status={order.status} />}</div>
      <a className="btn" href={whatsappUrl(order.customerPhone, orderMessage(shop, order))} target="_blank" rel="noreferrer" aria-label={`Avisar ${order.customerName} no WhatsApp`}><MessageCircle aria-hidden />Avisar</a>
    </li>
  );
}

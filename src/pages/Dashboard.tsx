import { MessageCircle, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { type Dashboard as Data, type DashboardOrder, QUOTE_WAIT_DAYS } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { deviceName, formatDate, orderMessage, useGet, whatsappUrl } from '../lib.ts';
import { Loading, StatusBadge, Tag } from '../ui.tsx';

/** Dias inteiros entre a data e hoje, pelo calendário. */
const daysSince = (iso: string) => {
  const then = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Math.round((new Date().setHours(0, 0, 0, 0) - then.setHours(0, 0, 0, 0)) / 86_400_000);
};
const ago = (iso: string) => { const n = daysSince(iso); return n <= 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`; };

export function Dashboard() {
  const { data, error, reload } = useGet<Data>('/dashboard');
  const groups: { key: keyof Omit<Data, 'lowParts'>; title: string; detail: (o: DashboardOrder) => string; hint?: string }[] = [
    { key: 'late', title: 'Atrasadas', detail: (o) => `Previsão era ${formatDate(o.since)}, ${ago(o.since)}` },
    { key: 'today', title: 'Para entregar hoje', detail: () => 'Previsão para hoje' },
    { key: 'waiting', title: 'Orçamentos sem resposta', detail: (o) => `Enviado ${ago(o.since)}`, hint: `Aparecem depois de ${QUOTE_WAIT_DAYS} dias sem resposta` },
    { key: 'ready', title: 'Prontas para retirada', detail: (o) => `Pronta ${ago(o.since)}` },
  ];
  const nothing = data && !data.lowParts.length && groups.every((g) => !data[g.key].length);
  return (
    <>
      <div className="page-head"><h1>Painel do dia</h1><div className="actions"><Link className="btn" to="/vendas">Venda de balcão</Link><Link className="btn primary" to="/ordens/nova"><Plus aria-hidden />Nova ordem</Link></div></div>
      {!data ? <Loading error={error} retry={reload} /> : nothing ? <div className="empty"><p>Nada pendente: sem atrasos, orçamentos parados, retiradas ou peças em falta.</p><Link className="btn" to="/ordens">Ver ordens</Link></div> : (
        <div className="reports">
          {groups.filter((g) => data[g.key].length).map((g) => (
            <section key={g.key} className="card stack"><div className="split"><h2>{g.title}</h2><strong className={g.key === 'late' ? 'total late' : 'total'}>{data[g.key].length === 50 ? '50+' : data[g.key].length}</strong></div>
              {g.hint && <p className="muted">{g.hint}.</p>}
              <ul className="team">{data[g.key].map((o) => <Row key={o.id} order={o} detail={g.detail(o)} showStatus={g.key === 'late' || g.key === 'today'} />)}</ul></section>
          ))}
          {data.lowParts.length > 0 && <section className="card stack"><div className="split"><h2>Peças para repor</h2><strong className="total">{data.lowParts.length === 50 ? '50+' : data.lowParts.length}</strong></div>
            <ul className="team">{data.lowParts.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>Avisar quando chegar a {p.minQuantity}</small></div><span>{p.quantity === 0 ? 'Acabou' : `Restam ${p.quantity}`}</span></li>)}</ul>
            <div><Link className="btn" to="/estoque">Abrir estoque</Link></div></section>}
        </div>
      )}
    </>
  );
}

function Row({ order, detail, showStatus }: { order: DashboardOrder; detail: string; showStatus: boolean }) {
  const { shop } = useSession();
  return (
    <li>
      <Link className="plain" to={`/ordens/${order.id}`}><Tag id={order.id} /></Link>
      <div><Link className="plain" to={`/ordens/${order.id}`}><strong>{deviceName(order)}</strong></Link><small>{order.customerName}. {detail}.</small>{showStatus && <StatusBadge status={order.status} />}</div>
      <a className="btn" href={whatsappUrl(order.customerPhone, orderMessage(shop, order))} target="_blank" rel="noreferrer" aria-label={`Avisar ${order.customerName} no WhatsApp`}><MessageCircle aria-hidden />Avisar</a>
    </li>
  );
}

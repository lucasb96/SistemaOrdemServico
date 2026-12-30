import { ClipboardList, Search, ShieldCheck, SquareKanban } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { type OrderList, type OrderSummary, STATUS_LABEL, type Status, STATUSES } from '../../shared/domain.ts';
import { api, deviceName, formatDate, isLate, money, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead, StatusBadge, Tag } from '../ui.tsx';

export function Orders() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'open';
  const q = params.get('q') ?? '';
  const mine = params.get('minhas') ?? '';
  const [term, setTerm] = useState(q);
  const update = (next: Record<string, string>) => setParams((prev) => {
    const merged = new URLSearchParams(prev);
    for (const [key, value] of Object.entries(next)) value ? merged.set(key, value) : merged.delete(key);
    return merged;
  }, { replace: true });

  useEffect(() => {
    if (term === q) return;
    const timer = setTimeout(() => update({ q: term }), 250);
    return () => clearTimeout(timer);
  });

  const query = new URLSearchParams({ status, q, mine }).toString();
  const { data, error, loading, reload, setData } = useGet<OrderList>(`/orders?${query}`);
  const more = useAction();
  const count = (s: Status) => data?.counts[s] ?? 0;
  const open = STATUSES.filter((s) => s !== 'delivered' && s !== 'canceled').reduce((n, s) => n + count(s), 0);
  const filters: [string, string, number][] = [
    ['open', 'Em aberto', open],
    ...STATUSES.filter((s) => count(s) > 0 || s === status).map((s): [string, string, number] => [s, STATUS_LABEL[s], count(s)]),
  ];

  return (
    <>
      <PageHead title="Ordens de serviço"><Link className="btn" to="/ordens/quadro"><SquareKanban aria-hidden />Quadro</Link><Link className="btn" to="/garantias"><ShieldCheck aria-hidden />Garantias</Link><Link className="btn" to="/esquecidos">Aparelhos esquecidos</Link></PageHead>
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar ordens" placeholder="Número, cliente, telefone, aparelho ou lugar"
        value={term} onChange={(e) => setTerm(e.target.value)} /></div>
      <div className="filters" role="group" aria-label="Filtrar ordens">
        <button aria-pressed={!!mine} onClick={() => update({ minhas: mine ? '' : '1' })}>Só as minhas</button>
        {filters.map(([key, label, n]) => (
          <button key={key} aria-pressed={status === key} onClick={() => update({ status: key === 'open' ? '' : key })}>{label} <b>{n}</b></button>
        ))}
      </div>
      {!data ? <Loading error={error} retry={reload} /> : data.orders.length ? (
        <div aria-busy={loading}><OrderTable orders={data.orders} /></div>
      ) : (
        <Empty icon={<ClipboardList />}>
          <p>{q ? `Nada encontrado para “${q}” nesta situação.` : mine ? 'Nenhuma ordem sob sua responsabilidade aqui.' : 'Nenhuma ordem por aqui.'}</p>
          {!q && !mine && status === 'open' && <Link className="btn" to="/ordens/nova">Receber um aparelho</Link>}
        </Empty>
      )}
      <Alert error={more.error} />
      {data?.hasMore && <button className="btn" disabled={more.busy || loading} onClick={() => more.run(async () => {
        const next = await api<OrderList>('GET', `/orders?${query}&offset=${data.orders.length}`);
        setData({ ...next, orders: [...data.orders, ...next.orders.filter((o) => !data.orders.some((x) => x.id === o.id))] });
      })}>Carregar mais</button>}
    </>
  );
}

export function OrderTable({ orders }: { orders: OrderSummary[] }) {
  return (
    <table className="orders">
      <thead><tr><th>OS</th><th>Aparelho</th><th>Cliente</th><th>Situação</th><th>Previsão</th><th className="num">Orçamento</th></tr></thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id}>
            <td><Link to={`/ordens/${o.id}`} className="row-link"><Tag id={o.id} /></Link></td>
            <td><strong>{deviceName(o)}</strong><small>{[o.deviceType, o.shelf].filter(Boolean).join(', ')}</small></td>
            <td>{o.customerName}<small>{o.customerPhone}</small></td>
            <td><StatusBadge status={o.status} />{o.technicianName && <small>{o.technicianName}</small>}</td>
            <td className={isLate(o) ? 'late' : undefined}>{o.dueDate ? formatDate(o.dueDate) : 'Sem data'}{isLate(o) && <small>Atrasada</small>}</td>
            <td className="num">{o.totalCents ? money(o.totalCents) : '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

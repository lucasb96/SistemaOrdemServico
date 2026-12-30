import { Banknote, BellRing, CalendarCheck, CalendarClock, CircleAlert, Hourglass, PackageCheck, PackageX, Replace, Truck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { type Dashboard as Data, type DashboardOrder, type DashboardPart, FORGOTTEN_DAYS, QUOTE_WAIT_DAYS } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, deviceName, formatDate, isExpired, isLate, money, today, useGet } from '../lib.ts';
import { Empty, Loading, PageHead, StatusBadge, Tag, WhatsApp } from '../ui.tsx';

const count = (list: unknown[]) => (list.length === 50 ? '50+' : list.length);

export function Dashboard() {
  const { data, error, reload } = useGet<Data>('/dashboard');
  const { needsRecovery } = useSession();
  const groups: { key: 'late' | 'today' | 'waiting' | 'ready'; title: string; detail: (o: DashboardOrder) => string; hint?: string }[] = [
    { key: 'late', title: 'Atrasadas', detail: (o) => `Previsão era ${formatDate(o.since)}, ${ago(o.since)}` },
    { key: 'today', title: 'Para entregar hoje', detail: () => 'Previsão para hoje' },
    { key: 'waiting', title: 'Orçamentos sem resposta', detail: (o) => `Enviado ${ago(o.since)}${isExpired(o) ? `, venceu em ${formatDate(o.quoteUntil!)}` : o.quoteUntil === today() ? ', vence hoje' : ''}`, hint: `Aparecem depois de ${QUOTE_WAIT_DAYS} dias sem resposta ou quando vencem` },
    { key: 'ready', title: 'Prontas para retirada', detail: (o) => `Pronta ${ago(o.since)}${o.shelf && `, em ${o.shelf}`}` },
  ];
  const nothing = data && !data.appointments.length && !data.lowParts.length && !data.parts.length && groups.every((g) => !data[g.key].length);
  return (
    <>
      <PageHead title="Painel do dia" subtitle={new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())}><Link className="btn" to="/agenda">Agenda</Link><Link className="btn" to="/vendas">Venda de balcão</Link></PageHead>
      {needsRecovery && <div className="note split"><p>Gere um código de recuperação. Sem ele, esquecer a senha pode deixar a loja sem acesso de administrador.</p><Link className="btn" to="/ajustes/seguranca">Gerar código</Link></div>}
      {!data ? <Loading error={error} retry={reload} /> : <>
        <div className="tiles">
          <Tile to="#late" value={count(data.late)} label="Atrasadas" icon={<CircleAlert aria-hidden />} alarm={data.late.length > 0} />
          <Tile to="#today" value={count(data.today)} label="Entregar hoje" icon={<Truck aria-hidden />} />
          <Tile to="#ready" value={count(data.ready)} label="Prontas" icon={<PackageCheck aria-hidden />} />
          <Tile to="#waiting" value={count(data.waiting)} label="Sem resposta" icon={<Hourglass aria-hidden />} />
          <Tile to="/avisos" value={data.queue} label="Avisar hoje" title="Clientes que esperam uma mensagem" icon={<BellRing aria-hidden />} />
          <Tile to="/esquecidos" value={data.forgotten} label="Esquecidas" icon={<PackageX aria-hidden />} title={`Prontas há ${FORGOTTEN_DAYS} dias ou mais`} />
          <Tile to="/receber" value={money(data.debts.cents)} label="A receber" icon={<Banknote aria-hidden />} />
          {data.outside.count > 0 && <Tile to="/fora" value={data.outside.count} label={data.outside.late ? `Fora da loja, ${data.outside.late} ${data.outside.late === 1 ? 'atrasado' : 'atrasados'}` : 'Fora da loja'} title="Aparelhos em outra oficina ou emprestados" icon={<Replace aria-hidden />} alarm={data.outside.late > 0} />}
          {data.bills && <Tile to="/contas" value={money(data.bills.cents)} label={data.bills.late ? `A pagar, ${data.bills.late} ${data.bills.late === 1 ? 'vencida' : 'vencidas'}` : 'A pagar'} title="Contas vencidas ou que vencem nos próximos dias" icon={<CalendarClock aria-hidden />} alarm={data.bills.late > 0} />}
        </div>
        {nothing ? <Empty icon={<PackageCheck />}><p>Nada pendente: sem atrasos, retiradas ou peças para repor.</p><Link className="btn" to="/ordens">Ver todas as ordens</Link></Empty> : (
          <div className="reports">
            {data.appointments.length > 0 && <section className="card stack"><div className="split"><h2 className="with-icon"><CalendarCheck aria-hidden />Horários marcados</h2><strong className="total">{data.appointments.length}</strong></div>
              <ul className="team">{data.appointments.map((a) => <li key={a.id}><div><strong>{a.day === today() ? a.time : `${formatDate(a.day).slice(0, 5)}, ${a.time}`}, {a.name}</strong><small>{[a.kind === 'visit' ? `Visita: ${a.address}` : 'Na loja', [a.deviceType, a.model].filter(Boolean).join(' '), a.technicianName && `com ${a.technicianName}`].filter(Boolean).join(', ')}</small>{a.day < today() && <small className="field-error">O horário passou sem resposta.</small>}</div><Link className="btn" to="/agenda">Ver na agenda</Link></li>)}</ul></section>}
            {groups.filter((g) => data[g.key].length > 0).map((g) => (
              <section key={g.key} id={g.key} className="card stack"><div className="split"><h2>{g.title}</h2><strong className={g.key === 'late' ? 'total late' : 'total'}>{count(data[g.key])}</strong></div>
                {g.hint && <p className="muted">{g.hint}.</p>}
                <ul className="team">{data[g.key].map((o) => <Row key={o.id} order={o} detail={g.detail(o)} showStatus={g.key === 'late' || g.key === 'today'} />)}</ul></section>
            ))}
            {data.parts.length > 0 && <section className="card stack"><div className="split"><h2>Aguardando peça</h2><strong className="total">{count(data.parts)}</strong></div>
              <ul className="team">{data.parts.map((o) => <Row key={o.id} order={o} detail={partDetail(o)} late={o.since !== null && o.since < today()} />)}</ul></section>}
            {data.lowParts.length > 0 && <section className="card stack"><div className="split"><h2>Peças para repor</h2><strong className="total">{count(data.lowParts)}</strong></div>
              <ul className="team">{data.lowParts.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>Avisar quando chegar a {p.minQuantity}</small></div><span>{p.quantity === 0 ? 'Acabou' : `Restam ${p.quantity}`}</span></li>)}</ul>
              <div><Link className="btn" to="/compras">Abrir lista de compras</Link></div></section>}
          </div>
        )}
      </>}
    </>
  );
}

function Tile({ to, value, label, icon, alarm, title }: { to: string; value: ReactNode; label: string; icon: ReactNode; alarm?: boolean; title?: string }) {
  const body = <><span>{icon}{label}</span><strong>{value}</strong></>;
  const className = alarm ? 'tile alarm' : 'tile';
  return to.startsWith('#') ? <a className={className} href={to} title={title}>{body}</a> : <Link className={className} to={to} title={title}>{body}</Link>;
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
      <WhatsApp shop={shop} order={order} label="Avisar" name={`Avisar ${order.customerName} no WhatsApp`} />
    </li>
  );
}

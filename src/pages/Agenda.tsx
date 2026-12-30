import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Agenda as Data, OrderSummary } from '../../shared/domain.ts';
import { api, deviceName, formatDate, formValues, today, useAction, useGet } from '../lib.ts';
import { Appointments } from './Appointments.tsx';
import { Alert, Field, Loading, PageHead, StatusBadge, Tag } from '../ui.tsx';

const shift = (day: string, days: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const weekday = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
const orders = (n: number) => `${n} ${n === 1 ? 'ordem' : 'ordens'}`;

export function Agenda() {
  const [from, setFrom] = useState(today);
  const { data, error, loading, reload } = useGet<Data>(`/agenda?from=${from}`);
  const [editing, setEditing] = useState<OrderSummary | null>(null);
  if (!data) return <><PageHead title="Agenda da bancada" /><Loading error={error} retry={reload} /></>;
  const days = Array.from({ length: 7 }, (_, i) => shift(data.from, i));
  const late = data.orders.filter((o) => o.dueDate !== null && o.dueDate < today());
  const loose = data.orders.filter((o) => o.dueDate === null);
  const week = data.orders.filter((o) => o.dueDate !== null && o.dueDate >= today() && days.includes(o.dueDate));
  const known = new Set(data.team.map((t) => t.id));
  const people: { id: number | null; name: string }[] = [...data.team, { id: null, name: 'Sem responsável' }];
  const mine = (id: number | null) => (o: OrderSummary) => (id === null ? !o.technicianId || !known.has(o.technicianId) : o.technicianId === id);
  const Chip = ({ order, who }: { order: OrderSummary; who?: boolean }) => (
    <button className="chip" onClick={() => setEditing(order)}><Tag id={order.id} /><span>{deviceName(order)}</span>{order.status === 'waiting_part' && <StatusBadge status="waiting_part" />}{who && <small>{[order.technicianName ?? 'Sem responsável', order.dueDate && `era ${formatDate(order.dueDate)}`].filter(Boolean).join(', ')}</small>}</button>
  );
  return (
    <>
      <PageHead title="Agenda da bancada" subtitle={`Horários marcados e consertos prometidos de ${formatDate(data.from)} a ${formatDate(data.to)}.`}>
        <button className="btn" onClick={() => setFrom(shift(from, -7))}><ChevronLeft aria-hidden />Semana anterior</button>
        {from !== today() && <button className="btn" onClick={() => setFrom(today())}>Hoje</button>}
        <button className="btn" onClick={() => setFrom(shift(from, 7))}>Próxima semana<ChevronRight aria-hidden /></button>
      </PageHead>
      <Appointments list={data.appointments} team={data.team} onChange={reload} />
      {late.length > 0 && <section className="card stack"><div className="split"><h2>Atrasadas</h2><strong className="total late">{late.length}</strong></div><div className="chips">{late.map((o) => <Chip key={o.id} order={o} who />)}</div></section>}
      <div className="stack" aria-busy={loading}>{people.map((p) => {
        const list = week.filter(mine(p.id));
        const total = data.orders.filter(mine(p.id)).length;
        if (p.id === null && !list.length) return null;
        return (
          <section key={p.id ?? 0} className="card stack"><div className="split"><h2>{p.name}</h2><span className="muted">{list.length ? `${orders(list.length)} nesta semana` : 'Livre nesta semana'}{total > list.length && `, ${total} em aberto`}</span></div>
            <ol className="week">{days.map((d) => { const here = list.filter((o) => o.dueDate === d); return (
              <li key={d} className={[d === today() && 'now', !here.length && 'free'].filter(Boolean).join(' ')}><h3>{weekday(d)} {d.slice(8)}/{d.slice(5, 7)}{here.length > 1 && <b aria-label={orders(here.length)}>{here.length}</b>}</h3>{here.map((o) => <Chip key={o.id} order={o} />)}</li>); })}</ol>
          </section>);
      })}</div>
      {loose.length > 0 && <section className="card stack"><div className="split"><h2>Sem previsão</h2><strong className="total">{loose.length}</strong></div><p className="muted">Toque na ordem para marcar o dia e o responsável.</p><div className="chips">{loose.map((o) => <Chip key={o.id} order={o} who />)}</div></section>}
      {editing && <Reschedule key={editing.id} order={editing} team={data.team} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />}
    </>
  );
}

function Reschedule({ order, team, onClose, onSaved }: { order: OrderSummary; team: Data['team']; onClose: () => void; onSaved: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { busy, error, run } = useAction();
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="panel" aria-label={`Ordem de ${order.customerName}`} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        const dueDate = values.dueDate || null;
        const technicianId = values.technicianId ? Number(values.technicianId) : null;
        void run(async () => {
          if (dueDate !== order.dueDate) await api('PUT', `/orders/${order.id}/due`, { dueDate });
          if (technicianId !== order.technicianId) await api('PUT', `/orders/${order.id}/technician`, { technicianId });
          await onSaved();
        }, 'Agenda atualizada');
      }}>
        <div className="split"><div className="title-row"><Tag id={order.id} /><div><strong>{deviceName(order)}</strong><small>{order.customerName}</small></div></div><button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}><X aria-hidden /></button></div>
        <div><StatusBadge status={order.status} /></div>
        <Field label="Previsão de entrega" name="dueDate" type="date" defaultValue={order.dueDate ?? ''} error={error} />
        <div className="field"><label htmlFor="who">Responsável</label><select id="who" name="technicianId" defaultValue={order.technicianId ?? ''}><option value="">Ninguém</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          {order.technicianId && !team.some((t) => t.id === order.technicianId) && <option value={order.technicianId}>{order.technicianName}</option>}</select></div>
        <p className="muted">O cliente não é avisado da nova data. Combine com ele.</p>
        <Alert error={error} />
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><Link className="btn" to={`/ordens/${order.id}`}>Abrir ordem</Link></div>
      </form>
    </dialog>
  );
}

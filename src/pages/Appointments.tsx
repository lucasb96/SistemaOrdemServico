import { MapPin, MessageCircle, Plus, Store, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type Appointment, APPOINTMENT_LABEL } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, appointmentMessage, formatDate, formValues, osNumber, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Area, Field } from '../ui.tsx';

export function AppointmentWhatsApp({ appointment: a, label, primary, onSent }: { appointment: Appointment; label: string; primary?: boolean; onSent?: () => unknown }) {
  const { shop } = useSession();
  return <a className={primary ? 'btn primary' : 'btn'} target="_blank" rel="noreferrer" aria-label={`${label}: ${a.name}, no WhatsApp`} href={whatsappUrl(a.phone, appointmentMessage(shop, a))}
    onClick={() => void api('POST', `/appointments/${a.id}/notices`).then(onSent, () => undefined)}><MessageCircle aria-hidden />{label}</a>;
}

const dayName = (day: string) => (day === today() ? 'Hoje' : new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase()));
const missed = (a: Appointment) => a.status === 'open' && a.day < today();

/** Horários do cliente. Fica acima dos consertos prometidos, na mesma agenda. */
export function Appointments({ list, team, onChange }: { list: Appointment[]; team: { id: number; name: string }[]; onChange: () => Promise<void> }) {
  const [form, setForm] = useState<Appointment | 'new' | null>(null);
  const { busy, error, run } = useAction();
  const days = [...new Set(list.map((a) => a.day))];
  const set = (a: Appointment, status: Appointment['status'], text: string) => run(async () => { await api('POST', `/appointments/${a.id}/status`, { status }); await onChange(); }, text);
  return (
    <section className="card stack"><div className="split"><h2>Horários marcados</h2><button className="btn" onClick={() => setForm('new')}><Plus aria-hidden />Marcar horário</button></div>
      <Alert error={error} />
      {!list.length && <p className="muted">Nenhum horário marcado nesta semana. Serve para combinar entrega na loja ou visita na casa do cliente.</p>}
      {days.map((day) => <div key={day}><h3>{dayName(day)}, {formatDate(day).slice(0, 5)}</h3><ul className="team">{list.filter((a) => a.day === day).map((a) => (
        <li key={a.id} className={`wrap-row${a.status === 'open' ? '' : ' past'}`}>
          <div><strong>{a.time}, {a.name}</strong><small className="with-icon">{a.kind === 'visit' ? <MapPin aria-hidden /> : <Store aria-hidden />}{a.kind === 'visit' ? `Visita: ${a.address}` : APPOINTMENT_LABEL.shop}</small>
            <small>{[[a.deviceType, a.model].filter(Boolean).join(' '), a.notes, a.phone, a.technicianName && `com ${a.technicianName}`].filter(Boolean).join(', ')}</small>
            {missed(a) ? <small className="late">O horário passou. O cliente veio?</small> : a.status === 'missed' ? <small>Não veio</small> : a.status === 'done' && !a.orderId ? <small>Atendido, sem ordem</small> : a.notifiedAt && a.status === 'open' && <small>Lembrete enviado</small>}</div>
          <div className="actions">{a.orderId ? <Link className="btn" to={`/ordens/${a.orderId}`}>Ordem {osNumber(a.orderId)}</Link> : a.status === 'open' ? <>
            <button className="btn quiet" aria-label={`Editar o horário de ${a.name}`} onClick={() => setForm(a)}>Editar</button>
            {a.day <= today() && <button className="btn quiet" disabled={busy} aria-label={`${a.name} não veio`} onClick={() => void set(a, 'missed', 'Anotado')}>Não veio</button>}
            {a.day <= today() && <button className="btn quiet" disabled={busy} aria-label={`${a.name} foi atendido, sem ordem`} onClick={() => void set(a, 'done', 'Atendimento anotado')}>Só atendido</button>}
            {!missed(a) && <AppointmentWhatsApp appointment={a} label={a.notifiedAt ? 'Lembrar de novo' : 'Lembrar'} onSent={onChange} />}
            <Link className="btn primary" to={`/ordens/nova?horario=${a.id}`}>Abrir ordem</Link></>
            : a.status === 'missed' && <button className="btn" aria-label={`Remarcar ${a.name}`} onClick={() => setForm(a)}>Remarcar</button>}</div>
        </li>))}</ul></div>)}
      {form && <AppointmentForm key={form === 'new' ? 'new' : form.id} appointment={form === 'new' ? undefined : form} team={team} onClose={() => setForm(null)} onSaved={async () => { await onChange(); setForm(null); }} />}
    </section>
  );
}

function AppointmentForm({ appointment: a, team, onClose, onSaved }: { appointment?: Appointment | undefined; team: { id: number; name: string }[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { busy, error, run } = useAction();
  const [kind, setKind] = useState<Appointment['kind']>(a?.kind ?? 'shop');
  const [day, setDay] = useState(a && a.day >= today() ? a.day : today());
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="panel wide-panel" aria-label={a ? `Horário de ${a.name}` : 'Marcar horário'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const { technicianId, ...values } = formValues(e.currentTarget);
        const body = { ...values, technicianId: technicianId ? Number(technicianId) : null };
        void run(async () => { await (a ? api('PUT', `/appointments/${a.id}`, body) : api('POST', '/appointments', body)); await onSaved(); }, a ? 'Horário salvo' : 'Horário marcado');
      }}>
        <div className="split"><h2>{a ? `Horário de ${a.name}` : 'Marcar horário'}</h2><button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}><X aria-hidden /></button></div>
        <div className="segments">{(['shop', 'visit'] as const).map((k) => <label key={k}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} /><span>{k === 'shop' ? 'O cliente vem à loja' : 'Visita ao cliente'}</span></label>)}</div>
        <div className="grid">
          <Field label="Nome" name="name" required maxLength={120} autoComplete="off" defaultValue={a?.name} error={error} />
          <Field label="Telefone com DDD" name="phone" type="tel" required maxLength={30} autoComplete="off" defaultValue={a?.phone} error={error} />
          <Field label="Dia" name="day" type="date" required value={day} onChange={(e) => setDay(e.target.value)} error={error} />
          <Field label="Hora" name="time" type="time" required defaultValue={a?.time} error={error} />
        </div>
        <Taken day={day} except={a?.id} />
        {kind === 'visit' && <Field label="Endereço" name="address" required maxLength={300} autoComplete="off" defaultValue={a?.address} error={error} />}
        <div className="grid">
          <Field label="Tipo de aparelho" name="deviceType" maxLength={60} defaultValue={a?.deviceType} error={error} />
          <Field label="Modelo" name="model" maxLength={100} defaultValue={a?.model} error={error} />
          <div className="field"><label htmlFor="appointment-who">Quem atende</label><select id="appointment-who" name="technicianId" defaultValue={a?.technicianId ?? ''}><option value="">Qualquer pessoa</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        </div>
        <Area label="O que o cliente precisa" name="notes" rows={2} maxLength={1000} defaultValue={a?.notes} error={error} />
        <Alert error={error} />
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button>
          {a && <button type="button" className="btn quiet danger" disabled={busy} onClick={() => { if (confirm(`Cancelar o horário de ${a.name}?`)) void run(async () => { await api('POST', `/appointments/${a.id}/status`, { status: 'canceled' }); await onSaved(); }, 'Horário cancelado'); }}>Cancelar horário</button>}</div>
      </form>
    </dialog>
  );
}

/** Quem já está marcado no dia, para não juntar dois clientes na mesma hora. */
function Taken({ day, except }: { day: string; except?: number | undefined }) {
  const { data } = useGet<{ appointments: Appointment[] }>(`/agenda?from=${day || today()}`);
  const list = data?.appointments.filter((x) => x.day === day && x.status === 'open' && x.id !== except) ?? [];
  return list.length ? <p className="note" role="status">Já marcados neste dia: {list.map((x) => `${x.time} ${x.name}`).join(', ')}.</p> : null;
}

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { type Agenda, type Appointment, checksFor, type Customer, type Estimate, type Unlock } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, centsToInput, formatDate, formValues, money, readMoney, uploadPhotos, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading, PageHead } from '../ui.tsx';
import { ChecklistFields, readChecklist } from './Checklist.tsx';
import { CustomerPicker, customerBody } from './CustomerPicker.tsx';
import { DeviceFields } from './DeviceFields.tsx';
import { ShelfField } from './Shelf.tsx';
import { PendingPhotos } from './Photos.tsx';
import { checkUnlock, UnlockFields } from './Unlock.tsx';

export function NewOrder() {
  const [params] = useSearchParams();
  const preset = params.get('cliente');
  const estimate = params.get('orcamento');
  const appointment = params.get('horario');
  if (estimate) return <WithEstimate id={estimate} />;
  if (appointment) return <WithAppointment id={appointment} />;
  return preset ? <WithCustomer id={preset} /> : <OrderForm />;
}
function WithCustomer({ id }: { id: string }) {
  const { data, error, reload } = useGet<{ customer: Customer }>(`/customers/${encodeURIComponent(id)}`);
  return data ? <OrderForm initial={data.customer} /> : <Loading error={error} retry={reload} />;
}

function WithEstimate({ id }: { id: string }) {
  const { data, error, reload } = useGet<Estimate>(`/estimates/${encodeURIComponent(id)}`);
  return data ? <OrderForm estimate={data} /> : <Loading error={error} retry={reload} />;
}

function WithAppointment({ id }: { id: string }) {
  const { data, error, reload } = useGet<Appointment>(`/appointments/${encodeURIComponent(id)}`);
  return data ? <OrderForm appointment={data} /> : <Loading error={error} retry={reload} />;
}

function OrderForm({ initial = null, estimate, appointment }: { initial?: Customer | null; estimate?: Estimate; appointment?: Appointment }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [customer, setCustomer] = useState<Customer | null>(initial);
  const { user, shop } = useSession();
  const team = useGet<{ id: number; name: string }[]>('/team');
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [unlock, setUnlock] = useState<Unlock | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [deviceType, setDeviceType] = useState(estimate?.deviceType ?? appointment?.deviceType ?? '');
  const checks = checksFor(shop.checklists, deviceType);
  return (
    <form className="stack" onChange={(e) => { const field = e.target as unknown as HTMLInputElement; if (field.name === 'dueDate') setDueDate(field.value); if (field.name === 'deviceType') setDeviceType(field.value); }} onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      const { name: _name, phone: _phone, samePhone: _same, source: _source, dueDate, technicianId, diagnosticFeeCents: _fee, ...device } = values;
      void run(async () => {
        const body = { ...device, checklist: readChecklist(values, checks), unlock: checkUnlock(unlock), diagnosticFeeCents: readMoney(values, 'diagnosticFeeCents'), ...(estimate && { estimateId: estimate.id }), ...(appointment && { appointmentId: appointment.id }), dueDate: dueDate || null, technicianId: technicianId ? Number(technicianId) : null, ...customerBody(customer, values) };
        const { id } = await api<{ id: number }>('POST', '/orders', body);
        // A ordem já existe: uma falha nas fotos não pode levar a abri-la de novo.
        const photoError = await uploadPhotos(id, 'in', photos, true).then(() => undefined, (e: unknown) => (e instanceof ApiError ? e.message : 'erro inesperado.'));
        void navigate(`/ordens/${id}`, { state: { photoError } });
      });
    }}>
      <PageHead title="Nova ordem" subtitle="Só cliente, tipo de aparelho e defeito são obrigatórios." />
      {estimate && <p className="note">Do orçamento rápido: {estimate.service}, {money(estimate.priceCents)}. O serviço já entra no orçamento da ordem, para você conferir depois da análise.</p>}
      {appointment && <p className="note">Do horário marcado para {formatDate(appointment.day)}, às {appointment.time}.{appointment.kind === 'visit' && ` Visita em ${appointment.address}.`}</p>}
      <section className="card stack">
        <h2>Cliente</h2>
        <CustomerPicker askSource value={customer} preset={estimate ?? appointment} error={error} onPick={setCustomer} />
      </section>
      <section className="card stack"><h2>Aparelho</h2><DeviceFields order={estimate ? { deviceType: estimate.deviceType, brand: estimate.brand, model: estimate.model, reportedIssue: estimate.issue } : appointment && { deviceType: appointment.deviceType, model: appointment.model, reportedIssue: appointment.notes }} error={error} />
        <div className="grid"><div><ShelfField error={error} /></div>
        <div className="field"><label htmlFor="technician">Responsável pelo conserto</label>
          <select id="technician" name="technicianId" key={team.data ? 'pronto' : 'carregando'} defaultValue={appointment?.technicianId ?? (user.role === 'technician' ? user.id : '')}><option value="">Definir depois</option>{team.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div></div>
        {dueDate && <Workload day={dueDate} />}</section>
      <section className="card stack"><h2>Senha do aparelho</h2>
        <p className="muted">Só a equipe vê. É apagada quando a ordem é entregue ou cancelada.</p><UnlockFields value={unlock} onChange={setUnlock} /></section>
      <section className="card stack"><h2>Verificação na entrada</h2>
        <p className="muted">Teste na frente do cliente. O resultado aparece no link dele e na ordem impressa.</p><ChecklistFields key={checks.join()} checks={checks} /></section>
      <section className="card stack"><h2>Diagnóstico</h2><div className="half">
        <Field label="Taxa de diagnóstico em reais" name="diagnosticFeeCents" inputMode="decimal" required defaultValue={centsToInput(shop.diagnosticFeeCents)}
          hint="Cobrada só se o cliente recusar o orçamento. Avise antes de receber o aparelho." error={error} /></div></section>
      <PendingPhotos photos={photos} onChange={setPhotos} />
      <Alert error={error} />
      <div><button className="btn primary big" disabled={busy}>Abrir ordem</button></div>
    </form>
  );
}

/** Quem já tem entrega prometida para o mesmo dia. */
function Workload({ day }: { day: string }) {
  const { data } = useGet<Agenda>(`/agenda?from=${day}`);
  if (!data) return null;
  const orders = data.orders.filter((o) => o.dueDate === day);
  const count = Map.groupBy(orders, (o) => o.technicianName ?? 'sem responsável');
  return <p className={orders.length ? 'note' : 'muted'} role="status">{orders.length ? `Para ${formatDate(day)} já há ${orders.length} ${orders.length === 1 ? 'ordem' : 'ordens'}: ${[...count].map(([name, list]) => `${name} ${list.length}`).join(', ')}.` : `Nenhuma ordem prometida para ${formatDate(day)}.`}</p>;
}

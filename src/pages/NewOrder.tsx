import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { type Customer, phoneKey, type Unlock } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, centsToInput, formValues, readMoney, uploadPhotos, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading, PageHead } from '../ui.tsx';
import { ChecklistFields, readChecklist } from './Checklist.tsx';
import { DeviceFields } from './DeviceFields.tsx';
import { PendingPhotos } from './Photos.tsx';
import { checkUnlock, UnlockFields } from './Unlock.tsx';

export function NewOrder() {
  const [params] = useSearchParams();
  const preset = params.get('cliente');
  return preset ? <WithCustomer id={preset} /> : <OrderForm />;
}
function WithCustomer({ id }: { id: string }) {
  const { data, error, reload } = useGet<{ customer: Customer }>(`/customers/${encodeURIComponent(id)}`);
  return data ? <OrderForm initial={data.customer} /> : <Loading error={error} retry={reload} />;
}

function OrderForm({ initial = null }: { initial?: Customer | null }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [customer, setCustomer] = useState<Customer | null>(initial);
  const { user, shop } = useSession();
  const team = useGet<{ id: number; name: string }[]>('/team');
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [unlock, setUnlock] = useState<Unlock | null>(null);
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      const { name, phone, samePhone, dueDate, technicianId, diagnosticFeeCents: _fee, ...device } = values;
      void run(async () => {
        const body = { ...device, checklist: readChecklist(values), unlock: checkUnlock(unlock), diagnosticFeeCents: readMoney(values, 'diagnosticFeeCents'), dueDate: dueDate || null, technicianId: technicianId ? Number(technicianId) : null, ...(customer ? { customerId: customer.id } : { customer: { name, phone }, samePhone: samePhone === 'on' }) };
        const { id } = await api<{ id: number }>('POST', '/orders', body);
        // A ordem já existe: uma falha nas fotos não pode levar a abri-la de novo.
        const photoError = await uploadPhotos(id, 'in', photos, true).then(() => undefined, (e: unknown) => (e instanceof ApiError ? e.message : 'erro inesperado.'));
        void navigate(`/ordens/${id}`, { state: { photoError } });
      });
    }}>
      <PageHead title="Nova ordem" subtitle="Só cliente, tipo de aparelho e defeito são obrigatórios." />
      <section className="card stack">
        <h2>Cliente</h2>
        {customer ? (
          <div className="picked"><div><strong>{customer.name}</strong><small>{customer.phone}</small></div>
            <button type="button" className="btn" onClick={() => setCustomer(null)}>Trocar</button></div>
        ) : <CustomerPicker error={error} onPick={setCustomer} />}
      </section>
      <section className="card stack"><h2>Aparelho</h2><DeviceFields error={error} />
        <div className="field half"><label htmlFor="technician">Responsável pelo conserto</label>
          <select id="technician" name="technicianId" key={team.data ? 'pronto' : 'carregando'} defaultValue={user.role === 'technician' ? user.id : ''}><option value="">Definir depois</option>{team.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div></section>
      <section className="card stack"><h2>Senha do aparelho</h2>
        <p className="muted">Só a equipe vê. É apagada quando a ordem é entregue ou cancelada.</p><UnlockFields value={unlock} onChange={setUnlock} /></section>
      <section className="card stack"><h2>Verificação na entrada</h2>
        <p className="muted">Teste na frente do cliente. O resultado aparece no link dele e na ordem impressa.</p><ChecklistFields /></section>
      <section className="card stack"><h2>Diagnóstico</h2><div className="half">
        <Field label="Taxa de diagnóstico em reais" name="diagnosticFeeCents" inputMode="decimal" required defaultValue={centsToInput(shop.diagnosticFeeCents)}
          hint="Cobrada só se o cliente recusar o orçamento. Avise antes de receber o aparelho." error={error} /></div></section>
      <PendingPhotos photos={photos} onChange={setPhotos} />
      <Alert error={error} />
      <div><button className="btn primary big" disabled={busy}>Abrir ordem</button></div>
    </form>
  );
}

function CustomerPicker({ error, onPick }: { error: Parameters<typeof Field>[0]['error']; onPick: (c: Customer) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [owners, setOwners] = useState<Pick<Customer, 'id' | 'name' | 'phone'>[]>([]);
  const [matches, setMatches] = useState<Customer[]>([]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = name.trim().length < 2 ? [] : await api<Customer[]>('GET', `/customers?q=${encodeURIComponent(name.trim())}`).catch(() => []);
      if (current) setMatches(found.slice(0, 5));
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [name]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = phoneKey(phone).length < 10 ? [] : await api<typeof owners>('GET', `/customers/by-phone?phone=${encodeURIComponent(phone)}`).catch(() => []);
      if (current) setOwners(found);
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [phone]);
  const pick = async (id: number) => { const found = await api<{ customer: Customer }>('GET', `/customers/${id}`).catch(() => null); if (found) onPick(found.customer); };
  return (
    <>
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
          hint="Clientes já cadastrados aparecem abaixo" error={error} errorKey="customer.name" />
        <Field label="Telefone com DDD" name="phone" type="tel" required maxLength={30} autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} error={error} errorKey="customer.phone" />
      </div>
      {owners.length > 0 && <div className="note stack tight" role="status"><p>Este telefone já está cadastrado. É a mesma pessoa?</p>
        <div className="actions">{owners.slice(0, 5).map((c) => <button key={c.id} type="button" className="btn" onClick={() => void pick(c.id)}>Usar o cadastro de {c.name}</button>)}</div>
        <label className="check"><input type="checkbox" name="samePhone" />Não, é outra pessoa com o mesmo telefone</label></div>}
      {matches.length > 0 && <ul className="matches" aria-label="Clientes encontrados">{matches.map((c) => (
        <li key={c.id}><button type="button" onClick={() => onPick(c)}><strong>{c.name}</strong> {c.phone}</button></li>
      ))}</ul>}
    </>
  );
}

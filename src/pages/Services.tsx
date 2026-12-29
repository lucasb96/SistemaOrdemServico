import { Plus, Wrench } from 'lucide-react';
import { useState } from 'react';
import { money, type Part, type Service } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, formValues, readMoney, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Field, Loading, PageHead } from '../ui.tsx';

export function Services() {
  const { data, error, reload } = useGet<Service[]>('/services');
  const parts = useGet<Part[]>('/parts');
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const { can } = useSession();
  const saved = async () => { await reload(); setOpen(null); };
  return (
    <>
      <PageHead title="Serviços" subtitle="Serviços com preço pronto, para montar o orçamento mais rápido.">{open !== 'new' && can('prices') && <button className="btn primary" onClick={() => setOpen('new')}><Plus aria-hidden />Cadastrar serviço</button>}</PageHead>
      {open === 'new' && <section className="card"><ServiceForm parts={parts.data ?? []} onClose={() => setOpen(null)} onSaved={saved} /></section>}
      {!data ? <Loading error={error} retry={reload} /> : data.length ? <ul className="card team">{data.map((s) => (
        <li key={s.id}>{open === s.id ? <ServiceForm service={s} parts={parts.data ?? []} onClose={() => setOpen(null)} onSaved={saved} /> : <>
          <div><strong>{s.name}</strong><small>{s.partName ? `Inclui a peça ${s.partName}` : 'Sem peça'}</small></div>
          {!s.active && <span className="status">Fora de uso</span>}<strong>{money(s.priceCents)}</strong>
          {can('prices') && <button className="btn" onClick={() => setOpen(s.id)} aria-label={`Editar ${s.name}`}>Editar</button>}</>}</li>
      ))}</ul> : open !== 'new' && <Empty icon={<Wrench />}><p>Cadastre o que você mais faz, como “Troca de tela iPhone 13”.</p></Empty>}
    </>
  );
}

function ServiceForm({ service, parts, onClose, onSaved }: { service?: Service; parts: Part[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [partId, setPartId] = useState(service?.partId ? String(service.partId) : '');
  const save = (form: HTMLFormElement, active: boolean) => run(async () => {
    const values = formValues(form);
    await api(service ? 'PUT' : 'POST', service ? `/services/${service.id}` : '/services', { name: values.name, priceCents: readMoney(values, 'priceCents'), partId: partId ? Number(partId) : null, active });
    await onSaved();
  }, 'Serviço salvo');
  return (
    <form className="stack edit" onSubmit={(e) => { e.preventDefault(); void save(e.currentTarget, service?.active ?? true); }}>
      {!service && <h2>Novo serviço</h2>}
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={200} defaultValue={service?.name} error={error} />
        <Field label="Preço da mão de obra em reais" name="priceCents" inputMode="decimal" required defaultValue={service && centsToInput(service.priceCents)} placeholder="0,00" error={error} />
        <div className="field"><label htmlFor="service-part">Peça usada</label><select id="service-part" value={partId} onChange={(e) => setPartId(e.target.value)}><option value="">Nenhuma</option>
          {parts.filter((p) => p.active || p.id === service?.partId).map((p) => <option key={p.id} value={p.id}>{p.name}, {money(p.priceCents)}</option>)}</select><small>Entra no orçamento com o preço do estoque</small></div>
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Fechar</button>
        {service && <button type="button" className="btn" disabled={busy} onClick={(e) => void save(e.currentTarget.form!, !service.active)}>{service.active ? 'Tirar de uso' : 'Voltar a usar'}</button>}</div>
    </form>
  );
}

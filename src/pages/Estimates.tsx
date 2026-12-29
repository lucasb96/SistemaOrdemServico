import { MessageCircle, MessageCircleQuestion, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Estimate, EstimateList, Part, Service } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, centsToInput, daysSince, deviceName, estimateMessage, formatDate, formValues, money, osNumber, readMoney, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Empty, Field, Loading, PageHead } from '../ui.tsx';

export function EstimateWhatsApp({ estimate: e, kind, label, primary, onSent }: { estimate: Estimate; kind: 'price' | 'estimate'; label: string; primary?: boolean; onSent?: () => unknown }) {
  const { shop } = useSession();
  // Só o lembrete é anotado, porque quem acabou de receber o preço ainda pode ser lembrado.
  return <a className={primary ? 'btn primary' : 'btn'} target="_blank" rel="noreferrer" aria-label={`${label}: ${e.name}, no WhatsApp`} href={whatsappUrl(e.phone, estimateMessage(shop, e, kind))}
    onClick={() => { if (kind === 'estimate') void api('POST', `/estimates/${e.id}/notices`).then(onSent, () => undefined); }}><MessageCircle aria-hidden />{label}</a>;
}

const GROUPS = [['open', 'Esperando o cliente'], ['lost', 'Não quis'], ['converted', 'Virou ordem']] as const;

export function Estimates() {
  const { data, error, reload } = useGet<EstimateList>('/estimates');
  const [params, setParams] = useSearchParams();
  const wanted = Number(params.get('id')) || null;
  const [chosen, setGroup] = useState<Estimate['status'] | null>(null);
  const [form, setForm] = useState<'new' | number | null>(null);
  const [losing, setLosing] = useState<number | null>(null);
  const { busy, error: failed, run } = useAction();
  const group = chosen ?? data?.estimates.find((e) => e.id === wanted)?.status ?? 'open';
  const shown = data?.estimates.filter((e) => e.status === group && (!wanted || chosen || e.id === wanted)) ?? [];
  const done = async () => { await reload(); setForm(null); setLosing(null); };
  const r = data?.recent;
  return (
    <>
      <PageHead title="Orçamento rápido" subtitle="Preço passado no balcão ou no WhatsApp, sem abrir ordem.">{form !== 'new' && <button className="btn primary" onClick={() => setForm('new')}><Plus aria-hidden />Anotar preço</button>}</PageHead>
      {form === 'new' && <EstimateForm onClose={() => setForm(null)} onSaved={done} />}
      {!data ? <Loading error={error} retry={reload} /> : !data.estimates.length ? form !== 'new' && <Empty icon={<MessageCircleQuestion />}><p>Anote aqui quem só perguntou o preço. Dois dias depois, quem não voltou aparece em Avisos.</p></Empty> : <>
        {r && r.total > 0 && <p className="muted">Nos últimos 90 dias: {r.total} {r.total === 1 ? 'preço passado' : 'preços passados'}, {r.converted} {r.converted === 1 ? 'virou ordem' : 'viraram ordem'} ({Math.round((r.converted / r.total) * 100)}%).</p>}
        <div className="filters">{GROUPS.map(([key, label]) => <button key={key} aria-pressed={group === key} onClick={() => { setGroup(key); setParams({}, { replace: true }); }}>{label} <b>{data.estimates.filter((e) => e.status === key).length}</b></button>)}</div>
        <Alert error={failed} />
        {shown.length ? <ul className="card team">{shown.map((e) => (
          <li key={e.id} className="wrap-row">{form === e.id ? <EstimateForm estimate={e} onClose={() => setForm(null)} onSaved={done} /> : <>
            <div><strong>{e.name}</strong><span className="block">{e.service}, {deviceName(e)}: <strong>{money(e.priceCents)}</strong></span>
              <small>{[e.phone, `${ago(e.createdAt)}, por ${e.author}`, e.until && `vale até ${formatDate(e.until)}`, e.notifiedAt && `lembrado ${ago(e.notifiedAt)}`, e.lostReason].filter(Boolean).join(', ')}</small>{e.issue && <small>{e.issue}</small>}</div>
            <div className="actions">
              {e.status === 'open' && losing !== e.id && <><button className="btn quiet" onClick={() => setForm(e.id)} aria-label={`Editar o preço de ${e.name}`}>Editar</button><button className="btn quiet" onClick={() => setLosing(e.id)} aria-label={`${e.name} não quis`}>Não quis</button>
                {daysSince(e.createdAt) < 2 ? <EstimateWhatsApp estimate={e} kind="price" label="Enviar preço" /> : <EstimateWhatsApp estimate={e} kind="estimate" label="Lembrar" onSent={reload} />}
                <Link className="btn primary" to={`/ordens/nova?orcamento=${e.id}`}>Abrir ordem</Link></>}
              {e.status === 'lost' && <button className="btn" disabled={busy} onClick={() => void run(async () => { await api('POST', `/estimates/${e.id}/reopen`); await reload(); }, 'Orçamento reaberto')}>Voltou atrás</button>}
              {e.orderId && <Link className="btn" to={`/ordens/${e.orderId}`}>Ordem {osNumber(e.orderId)}</Link>}</div>
            {losing === e.id && <form className="actions edit" onSubmit={(ev) => { ev.preventDefault(); const { reason } = formValues(ev.currentTarget); void run(async () => { await api('POST', `/estimates/${e.id}/lost`, { reason }); await done(); }, 'Anotado'); }}>
              <Field label="Por que não quis" name="reason" list="lost-reasons" maxLength={200} autoFocus /><datalist id="lost-reasons">{['Achou caro', 'Fez em outro lugar', 'Vai comprar outro aparelho', 'Não respondeu'].map((x) => <option key={x} value={x} />)}</datalist>
              <button className="btn primary end" disabled={busy}>Salvar</button><button type="button" className="btn end" onClick={() => setLosing(null)}>Descartar</button></form>}
          </>}</li>))}</ul> : <p className="muted">Nenhum por aqui.</p>}
      </>}
    </>
  );
}

function EstimateForm({ estimate, onClose, onSaved }: { estimate?: Estimate; onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const services = useGet<Service[]>('/services');
  const parts = useGet<Part[]>('/parts');
  const [service, setService] = useState(estimate?.service ?? '');
  const [price, setPrice] = useState(estimate ? centsToInput(estimate.priceCents) : '');
  const priceOf = (s: Service) => s.priceCents + (parts.data?.find((p) => p.id === s.partId)?.priceCents ?? 0);
  return (
    <form className={estimate ? 'stack edit' : 'card stack'} onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => {
        const body = { ...values, priceCents: readMoney(values, 'priceCents'), until: values.until || null };
        await (estimate ? api('PUT', `/estimates/${estimate.id}`, body) : api('POST', '/estimates', body));
        await onSaved();
      }, 'Preço anotado');
    }}>
      {!estimate && <h2>Anotar preço</h2>}
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} autoComplete="off" autoFocus defaultValue={estimate?.name} error={error} />
        <Field label="Telefone com DDD" name="phone" type="tel" required maxLength={30} autoComplete="off" defaultValue={estimate?.phone} error={error} />
        <Field label="Tipo de aparelho" name="deviceType" required maxLength={60} defaultValue={estimate?.deviceType ?? 'Celular'} error={error} />
        <Field label="Marca" name="brand" maxLength={60} defaultValue={estimate?.brand} error={error} />
        <Field label="Modelo" name="model" maxLength={100} defaultValue={estimate?.model} error={error} />
      </div>
      {services.data?.some((s) => s.active) && <div><select className="from-stock" aria-label="Usar serviço pronto" value="" onChange={(e) => { const s = services.data?.find((x) => x.id === Number(e.target.value)); if (s) { setService(s.name); setPrice(centsToInput(priceOf(s))); } }}>
        <option value="">Serviço pronto…</option>{services.data.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}, {money(priceOf(s))}{s.partId && ' com a peça'}</option>)}</select></div>}
      <div className="grid">
        <Field label="Serviço" name="service" required maxLength={200} value={service} onChange={(e) => setService(e.target.value)} error={error} />
        <Field label="Preço passado em reais" name="priceCents" inputMode="decimal" required placeholder="0,00" value={price} onChange={(e) => setPrice(e.target.value)} error={error} />
        <Field label="Vale até" name="until" type="date" min={today()} defaultValue={estimate?.until ?? ''} hint="Se ficar vazio, a mensagem não fala em prazo" error={error} />
      </div>
      <Field label="Defeito relatado" name="issue" maxLength={1000} defaultValue={estimate?.issue} error={error} />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

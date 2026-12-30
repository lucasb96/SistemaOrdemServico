import { Copy, ExternalLink, FileText, Plus, Printer, QrCode, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { type Discount, discountLimit, discountOf, fitsDevice, hasOptions, type Item, orderTotal, pickItem, MANUAL_STATUSES, type ManualStatus, type OrderDetail, type Part, type Service, type Status, STATUS_LABEL, statusBlock, totalCents } from '../../shared/domain.ts';
import type { MessageKind } from '../../shared/messages.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, deviceName, feeText, formatDate, isExpired, formatDateTime, formValues, isLate, isLocalUrl, money, osNumber, parseMoney, percentToInput, readMoney, readPercent, toast, today, trackingUrl, useAction, useGet } from '../lib.ts';
import { Alert, Area, Field, Loading, StatusBadge, Steps, Tag, WhatsApp } from '../ui.tsx';
import { OrderChecklist } from './Checklist.tsx';
import { DeviceFields } from './DeviceFields.tsx';
import { DeviceHistory } from './DeviceHistory.tsx';
import { OrderOutside } from './Outside.tsx';
import { balanceOf, Payments } from './Payments.tsx';
import { OrderPhotos } from './Photos.tsx';
import { ReadyText } from './ReadyText.tsx';
import { OrderShelf } from './Shelf.tsx';
import { OrderSignatures } from './Sign.tsx';
import { OrderUnlock } from './Unlock.tsx';

type Props = { order: OrderDetail; onChange: (order: OrderDetail) => void };

export function Order() {
  const { id } = useParams();
  const { data: order, error, reload, setData } = useGet<OrderDetail>(`/orders/${id}`);
  if (!order || String(order.id) !== id) return <Loading error={error} retry={reload} />;
  const props = { order, onChange: setData };
  return (
    <>
      <div className="page-head">
        <div className="title-row"><Tag id={order.id} large /><div><h1>{deviceName(order)}</h1>
          <p className="muted">{order.deviceType}, recebido em {formatDate(order.createdAt)}</p></div></div>
        <div className="actions"><Link className="btn" to={`/ordens/${order.id}/etiqueta`}><QrCode aria-hidden />Etiqueta</Link>
          <Link className="btn" to={`/ordens/${order.id}/imprimir`}><Printer aria-hidden />Imprimir</Link>
          <Link className="btn" to={`/ordens/${order.id}/laudo`}><FileText aria-hidden />{order.report ? 'Laudo técnico' : 'Fazer laudo'}</Link></div>
      </div>
      <div className="columns" key={order.id}>
        <div className="stack">
          <Progress {...props} />
          <Quote key={`${order.quoteVersion}-${order.quoteStatus}`} {...props} />
          <Fee {...props} />
          <Payments {...props} />
          <OrderOutside {...props} />
          <OrderChecklist {...props} />
          <OrderSignatures order={order} />
          <OrderPhotos {...props} />
        </div>
        <div className="stack"><CustomerCard {...props} /><Device {...props} /><OrderUnlock {...props} /><Warranty order={order} />
          {order.serial && <DeviceHistory serial={order.serial} except={order.id} />}<History {...props} /></div>
      </div>
    </>
  );
}

/** O passo que normalmente vem depois. Ganha destaque para ninguém procurar entre os botões. */
const NEXT: Partial<Record<Status, { to: ManualStatus; label: string; text: string }>> = {
  received: { to: 'diagnosing', label: 'Iniciar análise', text: 'O aparelho aguarda a análise do técnico.' },
  approved: { to: 'repairing', label: 'Iniciar conserto', text: 'O cliente aprovou o orçamento.' },
  rejected: { to: 'ready', label: 'Marcar como pronto', text: 'O cliente recusou. Remonte o aparelho para a retirada.' },
  waiting_part: { to: 'repairing', label: 'A peça chegou', text: 'Quando a peça chegar, siga com o conserto.' },
  repairing: { to: 'ready', label: 'Marcar como pronto', text: 'Conserto em andamento.' },
  ready: { to: 'delivered', label: 'Registrar entrega', text: 'O aparelho aguarda a retirada.' },
};
const WAITING: Partial<Record<Status, string>> = { diagnosing: 'Monte o orçamento abaixo e libere para o cliente aprovar.', awaiting_approval: 'Aguardando o cliente responder ao orçamento. As outras etapas liberam depois da resposta.' };

function Progress({ order, onChange }: Props) {
  const { busy, error, run } = useAction();
  const team = useGet<{ id: number; name: string }[]>('/team');
  const set = (status: ManualStatus) => {
    if (status === 'canceled' && !confirm('Cancelar esta ordem? Peças já retiradas voltam ao estoque.')) return;
    const balance = balanceOf(order);
    const loan = order.loans.find((l) => !l.returnedDay);
    if ((status === 'delivered' || status === 'canceled') && loan && !confirm(`${loan.loanerName}, o aparelho reserva, ainda está com o cliente. Continuar mesmo assim?`)) return;
    if (status === 'delivered' && balance > 0 && order.customer.billingDays == null && !confirm(`Ainda falta receber ${money(balance)}. Entregar mesmo assim?`)) return;
    if (status === 'delivered' && order.checklist && !order.checklistOut && !confirm('A verificação da saída não foi feita. Sem ela, não há como provar que o aparelho saiu funcionando. Entregar mesmo assim?')) return;
    void run(async () => onChange(await api('POST', `/orders/${order.id}/status`, { status })), status === 'canceled' ? 'Ordem cancelada' : `Situação: ${STATUS_LABEL[status]}`);
  };
  const next = NEXT[order.status];
  const others = MANUAL_STATUSES.filter((s) => s !== order.status && s !== next?.to && !statusBlock(order.quoteStatus, s));
  const [waiting, setWaiting] = useState(false);
  return (
    <section className="card stack">
      <div className="split"><h2>Situação</h2><StatusBadge status={order.status} /></div>
      <Steps status={order.status} />
      {order.dueDate && <p className={isLate(order) ? 'late' : 'muted'}>Previsão: {formatDate(order.dueDate)}{isLate(order) && ', atrasada'}</p>}
      {order.partWait && !waiting && <div className="note split"><div><strong>{order.partWait.description || 'Peça não informada'}</strong>
        <span className="block">{[order.partWait.supplier, order.partWait.eta ? `${order.partWait.eta < today() ? 'deveria ter chegado em' : 'chega em'} ${formatDate(order.partWait.eta)}` : 'sem previsão de chegada'].filter(Boolean).join(', ')}</span></div>
        <button className="btn" onClick={() => setWaiting(true)}>Alterar</button></div>}
      {waiting ? <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const { eta, ...values } = formValues(e.currentTarget);
        void run(async () => { onChange(await api('POST', `/orders/${order.id}/status`, { status: 'waiting_part', part: { ...values, eta: eta || null } })); setWaiting(false); });
      }}>
        <h3>Aguardando peça</h3>
        <div className="grid">
          <Field label="Peça" name="description" maxLength={200} defaultValue={order.partWait?.description} error={error} errorKey="part.description" />
          <Field label="Fornecedor" name="supplier" maxLength={120} defaultValue={order.partWait?.supplier} error={error} errorKey="part.supplier" />
          <Field label="Previsão de chegada" name="eta" type="date" defaultValue={order.partWait?.eta ?? ''} error={error} errorKey="part.eta" />
        </div>
        <p className="muted">O cliente vê que a ordem aguarda uma peça. Estes detalhes ficam só para a equipe.</p>
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setWaiting(false)}>Descartar</button></div>
      </form> : <>
        {(next || WAITING[order.status]) && <div className="next"><p>{next?.text ?? WAITING[order.status]}</p>{next && <button className="btn primary" disabled={busy} onClick={() => set(next.to)}>{next.label}</button>}</div>}
        {others.length > 0 && <div className="actions"><span className="muted">Mudar para:</span>{others.map((s) => (
          <button key={s} className={s === 'canceled' ? 'btn quiet danger' : 'btn'} disabled={busy} onClick={() => (s === 'waiting_part' ? setWaiting(true) : set(s))}>{s === 'canceled' ? 'Cancelar ordem' : STATUS_LABEL[s]}</button>
        ))}</div>}
      </>}
      <div className="field half"><label htmlFor="technician">Responsável</label>
        <select id="technician" value={order.technicianId ?? ''} disabled={busy || !team.data} onChange={(e) => {
          const technicianId = e.target.value ? Number(e.target.value) : null;
          void run(async () => onChange(await api('PUT', `/orders/${order.id}/technician`, { technicianId })));
        }}><option value="">Ninguém</option>
          {team.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          {order.technicianId && !team.data?.some((t) => t.id === order.technicianId) && <option value={order.technicianId}>{team.data ? 'Funcionário sem acesso' : 'Carregando…'}</option>}
        </select></div>
      <Alert error={error} />
    </section>
  );
}

function Warranty({ order }: { order: OrderDetail }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  if (!order.warrantyOf && !order.warrantyUntil && !order.warrantyOrders.length) return null;
  const valid = order.warrantyUntil !== null && order.warrantyUntil >= today();
  return (
    <section className="card stack">
      <h2>Garantia</h2>
      {order.warrantyOf && <p>Este conserto é garantia da ordem <Link to={`/ordens/${order.warrantyOf}`}>{osNumber(order.warrantyOf)}</Link>.</p>}
      {order.warrantyUntil && <p>{valid ? 'Válida até' : 'Venceu em'} {formatDate(order.warrantyUntil)}.</p>}
      {order.warrantyUntil && <div><Link className="btn" to={`/ordens/${order.id}/garantia`}><Printer aria-hidden />Termo de garantia</Link></div>}
      {order.warrantyOrders.length > 0 && <p>Acionada em: {order.warrantyOrders.map((id, i) => <span key={id}>{i > 0 && ', '}<Link to={`/ordens/${id}`}>{osNumber(id)}</Link></span>)}</p>}
      {valid && !open && <div><button className="btn" onClick={() => setOpen(true)}>Acionar garantia</button></div>}
      {valid && open && <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void run(async () => { const { id } = await api<{ id: number }>('POST', `/orders/${order.id}/warranty`, values); void navigate(`/ordens/${id}`); });
      }}>
        <Area label="O que o cliente relatou agora" name="reportedIssue" required maxLength={1000} error={error} />
        <Alert error={error} />
        <div className="actions"><button className="btn primary" disabled={busy}>Abrir ordem de garantia</button><button type="button" className="btn" onClick={() => setOpen(false)}>Descartar</button></div>
      </form>}
    </section>
  );
}

interface Draft { key: number; kind: 'service' | 'part'; description: string; quantity: string; price: string; partId: number | null; /** Fixo, opcional ou uma das opções do grupo `choice`. */ mode: 'fixed' | 'optional' | 'choice'; choice: string; chosen: boolean }
let nextKey = 0;
const FIXED = { mode: 'fixed', choice: '', chosen: true } as const;
const blank = (): Draft => ({ key: nextKey++, kind: 'service', description: '', quantity: '1', price: '', partId: null, ...FIXED });

function Quote({ order, onChange }: Props) {
  const { busy, error, run } = useAction();
  const editable = order.quoteStatus === 'none' && order.status !== 'delivered' && order.status !== 'canceled';
  const [rows, setRows] = useState<Draft[]>(() => order.items.length
    ? order.items.map((i) => ({ key: nextKey++, kind: i.kind, description: i.description, quantity: String(i.quantity), price: centsToInput(i.unitCents), partId: i.partId, mode: i.choice ? 'choice' as const : i.optional ? 'optional' as const : 'fixed' as const, choice: i.choice, chosen: i.chosen }))
    : [blank()]);
  const [picked, setPicked] = useState(order.items);
  const parts = useGet<Part[]>('/parts');
  const services = useGet<Service[]>('/services');
  const add = (...drafts: Omit<Draft, 'key'>[]) => { setRows((all) => [...all.filter((r) => r.description.trim() || r.price.trim()), ...drafts.map((d) => ({ ...d, key: nextKey++ }))]); };
  const partDraft = (p: Part) => ({ kind: 'part' as const, description: p.name, quantity: '1', price: centsToInput(p.priceCents), partId: p.id, ...FIXED });
  const active = parts.data?.filter((p) => p.active) ?? [];
  const fitting = active.filter((p) => fitsDevice(p, order));
  const partOption = (p: Part) => <option key={p.id} value={p.id}>{p.name} ({p.quantity} em estoque{p.reserved > 0 && `, ${p.reserved} ${p.reserved === 1 ? 'reservada' : 'reservadas'}`})</option>;
  const choosing = order.quoteStatus === 'sent' && hasOptions(order.items);
  const act = (action: string) => run(async () => onChange(await api('POST', `/orders/${order.id}/quote`, { action, ...(action === 'approve' && choosing && { chosen: picked.filter((i) => i.chosen).map((i) => i.id) }) })));

  if (!editable) return (
    <section className="card stack">
      <h2>Orçamento</h2>
      {choosing ? <><p className="muted">O cliente escolhe pelo link. Se ele responder para você, marque a escolha aqui e registre a aprovação.</p><ChooseItems items={picked} discount={order} onPick={(id) => setPicked(pickItem(picked, id))} /></> : <ItemList order={order} />}
      <DiscountForm order={order} onChange={onChange} />
      <Reserved order={order} />
      {order.quoteStatus === 'sent' && order.quoteUntil && <p className={isExpired(order) ? 'note' : 'muted'}>{isExpired(order) ? `Venceu em ${formatDate(order.quoteUntil)}. O cliente não consegue mais aprovar pelo link. Confira os preços e renove, ou registre a resposta aqui.` : `Vale até ${formatDate(order.quoteUntil)}.`}</p>}
      {order.quoteStatus === 'sent' && <div className="actions">
        <button className="btn primary" disabled={busy || !picked.some((i) => i.chosen)} onClick={() => act('approve')}>Cliente aprovou{choosing && ` ${money(orderTotal({ ...order, items: picked }))}`}</button>
        <button className="btn" disabled={busy} onClick={() => act('reject')}>Cliente recusou</button>
        {order.quoteUntil && <button className="btn" disabled={busy} onClick={() => act('renew')}>Renovar prazo</button>}
      </div>}
      {order.quoteStatus !== 'none' && order.status !== 'delivered' && order.status !== 'canceled' &&
        <div><button className="btn" disabled={busy} onClick={() => { if (confirm('Reabrir para edição? O cliente precisará aprovar de novo.')) void act('reopen'); }}>Reabrir orçamento</button></div>}
      <Alert error={error} />
    </section>
  );

  const change = (key: number, patch: Partial<Draft>) => { setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r))); };
  const filled = rows.filter((r) => r.description.trim() || r.price.trim());
  const groupOf = (r: Draft) => (r.mode === 'choice' ? r.choice.trim().toLowerCase() : '');
  const valid = (r: Draft) => (r.mode !== 'choice' || groupOf(r) !== '') && r.description.trim() !== '' && /^[1-9]\d{0,3}$/.test(r.quantity) && parseMoney(r.price) !== null;
  const items = filled.filter(valid).map((r) => ({ kind: r.kind, description: r.description, quantity: Number(r.quantity), unitCents: parseMoney(r.price)!, partId: r.partId,
    choice: r.mode === 'choice' ? r.choice.trim() : '', optional: r.mode === 'optional',
    // No total entra o item indicado de cada grupo, ou o primeiro.
    chosen: r.mode === 'choice' ? (filled.find((x) => groupOf(x) === groupOf(r) && x.chosen) ?? filled.find((x) => groupOf(x) === groupOf(r))) === r : r.mode === 'fixed' || r.chosen }));
  const alone = filled.find((r) => groupOf(r) && filled.filter((x) => groupOf(x) === groupOf(r)).length < 2);
  const complete = items.length === filled.length;
  const save = () => api<OrderDetail>('PUT', `/orders/${order.id}/items`, { items });

  return (
    <section className="card stack">
      <h2>Orçamento</h2>
      <div className="items">
        {rows.map((r, i) => (
          <div className="item" key={r.key} role="group" aria-label={`Item ${i + 1}`}>
            <select aria-label="Tipo" value={r.kind} disabled={r.partId !== null} title={r.partId !== null ? 'Peça do estoque' : undefined} onChange={(e) => change(r.key, { kind: e.target.value as Draft['kind'] })}><option value="service">Serviço</option><option value="part">Peça</option></select>
            <input aria-label="Descrição" placeholder="Descrição" maxLength={200} value={r.description} onChange={(e) => change(r.key, { description: e.target.value })} />
            <input aria-label="Quantidade" inputMode="numeric" value={r.quantity} onChange={(e) => change(r.key, { quantity: e.target.value })} />
            <input aria-label="Valor unitário em reais" inputMode="decimal" placeholder="0,00" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} />
            <button className="icon-btn" aria-label={`Remover item ${i + 1}`} onClick={() => { setRows((all) => all.filter((x) => x.key !== r.key)); }}><Trash2 aria-hidden /></button>
            <div className="item-choice"><select aria-label="O cliente pode escolher?" value={r.mode} onChange={(e) => { const mode = e.target.value as Draft['mode']; change(r.key, { mode, chosen: mode !== 'choice', choice: r.choice || rows.find((x) => x.mode === 'choice')?.choice || '' }); }}>
              <option value="fixed">Sempre incluído</option><option value="optional">Cliente pode tirar</option><option value="choice">Uma das opções de…</option></select>
              {r.mode === 'choice' && <input aria-label="Nome da escolha" placeholder="Tela" maxLength={60} value={r.choice} onChange={(e) => change(r.key, { choice: e.target.value })} />}
              {r.mode === 'choice' && <label className="check"><input type="radio" name={`suggest-${groupOf(r)}`} checked={(rows.find((x) => groupOf(x) === groupOf(r) && x.chosen) ?? rows.find((x) => groupOf(x) === groupOf(r))) === r} onChange={() => setRows((all) => all.map((x) => (x.mode === 'choice' && groupOf(x) === groupOf(r) ? { ...x, chosen: x.key === r.key } : x)))} />Sugerida</label>}</div>
          </div>
        ))}
      </div>
      <div className="split"><div className="actions"><button className="btn" onClick={() => setRows((all) => [...all, blank()])}><Plus aria-hidden />Adicionar item</button>
        {services.data?.some((s) => s.active) && <select className="from-stock" aria-label="Adicionar serviço pronto" value="" onChange={(e) => {
          const service = services.data?.find((s) => s.id === Number(e.target.value));
          if (!service) return;
          const part = parts.data?.find((p) => p.id === service.partId);
          add(...(part ? [partDraft(part)] : []), { kind: 'service', description: service.name, quantity: '1', price: centsToInput(service.priceCents), partId: null, ...FIXED });
        }}><option value="">Serviço pronto…</option>{services.data.filter((s) => s.active).map((s) => {
          const part = parts.data?.find((p) => p.id === s.partId);
          return <option key={s.id} value={s.id}>{s.name}, {money(s.priceCents + (part?.priceCents ?? 0))}{part && ' com a peça'}</option>;
        })}</select>}
        {parts.data?.some((p) => p.active) && <select className="from-stock" aria-label="Adicionar peça do estoque" value="" onChange={(e) => {
          const part = parts.data?.find((p) => p.id === Number(e.target.value));
          if (part) add(partDraft(part));
        }}><option value="">Peça do estoque…</option>{fitting.length > 0 ? <><optgroup label={`Servem em ${deviceName(order)}`}>{fitting.map(partOption)}</optgroup><optgroup label="Outras peças">{active.filter((p) => !fitting.includes(p)).map(partOption)}</optgroup></> : active.map(partOption)}</select>}</div>
        <strong className="total">{money(orderTotal({ ...order, items }))}</strong></div>
      {discountOf(order, totalCents(items)) > 0 && <p className="muted">{money(totalCents(items))} menos {money(discountOf(order, totalCents(items)))} de desconto.</p>}
      <DiscountForm order={order} onChange={onChange} />
      {alone && <p className="field-error" role="status">Adicione outra opção de {alone.choice.trim()}, ou deixe o item como sempre incluído.</p>}
      {filled.some((r) => r.mode !== 'fixed') && !alone && <p className="muted">O total usa a opção sugerida e os itens que podem ser tirados. O cliente vê os preços e escolhe pelo link.</p>}
      {!complete && <p className="muted">Preencha descrição, quantidade e valor de cada item para salvar.</p>}
      <div className="actions">
        <button className="btn primary" disabled={busy || !complete || !!alone || !items.length} onClick={() => run(async () => { await save(); onChange(await api('POST', `/orders/${order.id}/quote`, { action: 'send' })); }, 'Orçamento liberado para o cliente')}>Liberar para aprovação</button>
        <button className="btn" disabled={busy || !complete || !!alone} onClick={() => run(async () => { onChange(await save()); }, 'Rascunho salvo')}>Salvar rascunho</button>
      </div>
      <Alert error={error} />
    </section>
  );
}

/** O desconto fica à parte dos itens, para aparecer ao cliente e somar no relatório. */
function DiscountForm({ order, onChange }: Props) {
  const { can, user } = useSession();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState(order.discountBps > 0);
  const given = order.discountBps > 0 || order.discountCents > 0;
  const limit = discountLimit(user);
  if (!can('discount') || !order.items.length || order.quoteStatus === 'rejected' || order.status === 'delivered' || order.status === 'canceled') return null;
  if (!open) return <div><button type="button" className="btn quiet" onClick={() => setOpen(true)}>{given ? 'Alterar desconto' : 'Dar desconto'}</button></div>;
  const save = (body: Partial<Discount>) => run(async () => { onChange(await api('PUT', `/orders/${order.id}/discount`, body)); setOpen(false); }, 'Desconto salvo');
  return (
    <form className="stack next" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => { onChange(await api('PUT', `/orders/${order.id}/discount`, percent ? { discountBps: readPercent(values, 'discount') } : { discountCents: readMoney(values, 'discount') })); setOpen(false); }, 'Desconto salvo');
    }}>
      <div className="grid">
        <div className="field"><label htmlFor="discount-kind">Desconto em</label><select id="discount-kind" value={percent ? 'percent' : 'cents'} onChange={(e) => setPercent(e.target.value === 'percent')}><option value="cents">Reais</option><option value="percent">Percentual</option></select></div>
        <Field key={String(percent)} label={percent ? 'Percentual' : 'Valor em reais'} name="discount" inputMode="decimal" required autoFocus defaultValue={percent ? (order.discountBps ? percentToInput(order.discountBps) : '') : order.discountCents ? centsToInput(order.discountCents) : ''} error={error}
          hint={[limit < 10_000 && `Seu limite é de ${percentToInput(limit)}%`, order.quoteStatus !== 'none' && 'O cliente já viu o orçamento, então só dá para aumentar'].filter(Boolean).join('. ')} />
      </div>
      <p className="muted">Vale sobre os itens já salvos do orçamento.</p>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar desconto</button>{given && order.quoteStatus === 'none' && <button type="button" className="btn" disabled={busy} onClick={() => void save({})}>Tirar desconto</button>}<button type="button" className="btn" onClick={() => setOpen(false)}>Descartar</button></div>
    </form>
  );
}

function Fee({ order, onChange }: Props) {
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const closed = order.status === 'delivered' || order.status === 'canceled';
  // Depois de aprovado a taxa não vale mais; em ordem encerrada só interessa se foi cobrada.
  if (order.quoteStatus === 'approved' || (closed && !(order.quoteStatus === 'rejected' && order.diagnosticFeeCents))) return null;
  const save = (diagnosticFeeCents: number) => run(async () => { onChange(await api('PUT', `/orders/${order.id}/fee`, { diagnosticFeeCents })); setEditing(false); });
  return (
    <section className="card stack">
      <div className="split"><h2>Taxa de diagnóstico</h2>{!closed && !editing && (order.quoteStatus === 'none' || order.diagnosticFeeCents > 0) &&
        <button className="btn" onClick={() => setEditing(true)}>Alterar</button>}</div>
      {editing ? <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void run(async () => { onChange(await api('PUT', `/orders/${order.id}/fee`, { diagnosticFeeCents: readMoney(values, 'diagnosticFeeCents') })); setEditing(false); });
      }}>
        <div className="half"><Field label="Valor em reais" name="diagnosticFeeCents" inputMode="decimal" required defaultValue={centsToInput(order.diagnosticFeeCents)} error={error}
          hint={order.quoteStatus === 'none' ? 'Use 0,00 para não cobrar' : 'O cliente já viu a taxa, então só dá para diminuir'} /></div>
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button>
          {order.diagnosticFeeCents > 0 && <button type="button" className="btn" disabled={busy} onClick={() => void save(0)}>Não cobrar</button>}
          <button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div>
      </form> : <p className={order.diagnosticFeeCents ? undefined : 'muted'}>{feeText(order) || 'Esta ordem não tem taxa.'}</p>}
      <Alert error={error} />
    </section>
  );
}

/** Peças que a ordem aprovada espera: separadas no estoque ou a comprar. */
function Reserved({ order }: { order: OrderDetail }) {
  const held = order.reservations.filter((r) => r.covered > 0);
  const missing = order.reservations.filter((r) => r.covered < r.needed);
  if (!order.reservations.length) return null;
  return <div className="note">{held.length > 0 && <p>Separadas no estoque para esta ordem: {held.map((r) => `${r.covered} × ${r.name}`).join(', ')}.</p>}
    {missing.length > 0 && <p>Falta comprar: {missing.map((r) => `${r.needed - r.covered} × ${r.name}`).join(', ')}. <Link to="/compras">Ver lista de compras</Link></p>}</div>;
}

type Choosable = Omit<Item, 'partId'>;
/** Escolha entre as opções do orçamento, igual para o cliente e para a equipe. */
export function ChooseItems<T extends Choosable>({ items, discount, onPick }: { items: T[]; discount: Discount; onPick: (id: number) => void }) {
  const groups = [...new Set(items.map((i) => i.choice).filter(Boolean))];
  const Price = ({ i }: { i: T }) => <span className="num">{money(i.quantity * i.unitCents)}</span>;
  const Name = ({ i }: { i: T }) => <span>{i.description}{i.quantity > 1 && <small>{i.quantity} × {money(i.unitCents)}</small>}</span>;
  const optional = items.filter((i) => i.optional);
  const fixed = items.filter((i) => !i.choice && !i.optional);
  return (
    <div className="stack">
      {groups.map((group) => <fieldset key={group} className="options"><legend>Escolha uma opção: {group}</legend>{items.filter((i) => i.choice === group).map((i) => (
        <label key={i.id}><input type="radio" name={`choice-${group}`} checked={i.chosen} onChange={() => onPick(i.id)} /><Name i={i} /><Price i={i} /></label>))}</fieldset>)}
      {fixed.length > 0 && <table className="lines"><tbody>{fixed.map((i) => <tr key={i.id}><td><Name i={i} /></td><td className="num"><Price i={i} /></td></tr>)}</tbody></table>}
      {optional.length > 0 && <fieldset className="options"><legend>Opcionais: desmarque o que não quiser</legend>{optional.map((i) => (
        <label key={i.id}><input type="checkbox" checked={i.chosen} onChange={() => onPick(i.id)} /><Name i={i} /><Price i={i} /></label>))}</fieldset>}
      {discountOf(discount, totalCents(items)) > 0 && <div className="split"><span>Desconto</span><span>− {money(discountOf(discount, totalCents(items)))}</span></div>}
      <div className="split" role="status"><h3>Total</h3><strong className="total">{money(orderTotal({ ...discount, items }))}</strong></div>
    </div>
  );
}

export function ItemList({ order, chosenOnly }: { order: Discount & { items: Choosable[] }; chosenOnly?: boolean }) {
  const discount = discountOf(order, totalCents(order.items));
  if (!order.items.length) return <p className="muted">Sem itens.</p>;
  return (
    <table className="lines"><tbody>
      {order.items.filter((i) => i.chosen || !chosenOnly).map((i, n) => <tr key={n} className={i.chosen ? undefined : 'voided'}><td>{i.description}<small>{i.kind === 'part' ? 'Peça' : 'Serviço'}{!i.chosen && ', não escolhido'}{i.quantity > 1 && `, ${i.quantity} × ${money(i.unitCents)}`}</small></td><td className="num">{money(i.quantity * i.unitCents)}</td></tr>)}
      {discount > 0 && <tr><td>Desconto{order.discountBps > 0 && ` de ${percentToInput(order.discountBps)}%`}</td><td className="num">− {money(discount)}</td></tr>}
    </tbody><tfoot><tr><th scope="row">Total</th><td className="num">{money(orderTotal(order))}</td></tr></tfoot></table>
  );
}

function Device({ order, onChange }: Props) {
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  if (!editing) return (
    <section className="card stack">
      <div className="split"><h2>Aparelho e diagnóstico</h2><button className="btn" onClick={() => setEditing(true)}>Editar</button></div>
      <dl>{([['Defeito relatado', order.reportedIssue], ['Diagnóstico', order.diagnosis || 'Ainda não registrado'], ['Série ou IMEI', order.serial], ['Estado', order.condition], ['Acessórios', order.accessories]] as const)
        .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <OrderShelf order={order} onChange={onChange} />
    </section>
  );
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => { onChange(await api('PUT', `/orders/${order.id}`, { ...values, dueDate: values.dueDate || null })); setEditing(false); }, 'Alterações salvas');
    }}>
      <h2>Aparelho e diagnóstico</h2>
      <Area label="Diagnóstico" name="diagnosis" maxLength={2000} defaultValue={order.diagnosis} hint="O cliente vê este texto junto com o orçamento" error={error} />
      <ReadyText kind="diagnosis" name="diagnosis" label="o diagnóstico" />
      <DeviceFields order={order} error={error} />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div>
    </form>
  );
}

function CustomerCard({ order, onChange }: Props) {
  const { shop } = useSession();
  const [manual, setManual] = useState('');
  const url = trackingUrl(shop, order.token);
  const balance = balanceOf(order);
  // Empresa com fatura é cobrada pela fatura.
  const owes = order.status === 'delivered' && balance > 0 && order.customer.billingDays == null && !order.invoiceId;
  const contact = (label: string, kind?: MessageKind) => <WhatsApp key={label} shop={shop} order={{ ...order, customerName: order.customer.name, customerPhone: order.customer.phone }} label={label}
    {...(kind && { kind })} cents={balance} primary={!(kind === 'review' && owes)} onSent={onChange} />;
  const served = order.status === 'delivered' && order.quoteStatus !== 'rejected';
  return (
    <section className="card stack">
      <h2>Cliente</h2>
      <p><Link to={`/clientes/${order.customer.id}`}><strong>{order.customer.name}</strong></Link><br />{order.customer.phone}</p>
      <div className="actions">
        {owes && contact('Cobrar no WhatsApp', 'debt')}
        {served ? contact('Pedir avaliação', 'review') : !owes && contact('Avisar no WhatsApp')}
        <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(url); toast('Link copiado'); } catch { setManual(url); } }}><Copy aria-hidden />Copiar link</button>
        <a className="btn" href={`/acompanhar/${order.token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />Ver como cliente</a>
      </div>
      {manual && <span className="muted wrap" role="status">{manual}</span>}
      {isLocalUrl(url) && <p className="note">O link ainda não abre fora da loja. A mensagem do WhatsApp vai sem ele. Para o cliente acessar de casa, publique o sistema e informe o endereço em Ajustes, Loja.</p>}
    </section>
  );
}

function History({ order, onChange }: Props) {
  const { busy, error, run } = useAction();
  return (
    <section className="card stack">
      <h2>Histórico</h2>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const { message, public: visible } = formValues(form);
        void run(async () => { onChange(await api('POST', `/orders/${order.id}/notes`, { message, public: visible === 'on' })); form.reset(); }, 'Anotação salva');
      }}>
        <Area label="Nova anotação" name="message" rows={2} required maxLength={1000} error={error} />
        <div className="split"><label className="check"><input type="checkbox" name="public" />Mostrar ao cliente</label><button className="btn" disabled={busy}>Anotar</button></div>
        <Alert error={error} />
      </form>
      <ol className="events">{order.events.map((e) => (
        <li key={e.id}><p>{e.message}</p><small>{formatDateTime(e.createdAt)}, {e.author ?? 'cliente'}{!e.public && <b> Interna</b>}</small></li>
      ))}</ol>
    </section>
  );
}

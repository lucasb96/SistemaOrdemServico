import { MessageCircle, PackageX, Plus, Printer, Replace, Smartphone } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { type Claim, CLAIM_OUTCOME_LABEL, CLAIM_OUTCOMES, type ClaimOutcome, type Loan, type Loaner, loanLate, METHOD_LABEL, METHODS, money, type OrderDetail, type Outside, type Outsourced, type Part } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, centsToInput, formatDate, formValues, osNumber, readMoney, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Empty, Field, Loading, PageHead, Tag } from '../ui.tsx';

// ---------- Outra oficina ----------
/** Um envio para outra oficina, com o próximo passo dele. Igual na ordem e na lista geral. */
function Job({ job: x, showOrder, onDone }: { job: Outsourced; showOrder?: boolean; onDone: (order: OrderDetail) => unknown }) {
  const { can } = useSession();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState<'return' | 'pay' | 'edit' | null>(null);
  const late = !x.returnedDay && x.due !== null && x.due < today();
  const post = (path: string, body: object, message: string) => run(async () => { await onDone(await api<OrderDetail>('POST', `/outsourced/${x.id}/${path}`, body)); setOpen(null); }, message);
  const free = !x.costCents;
  const state = !x.returnedDay ? `Saiu ${ago(x.sentDay)}${x.due ? `, ${late ? 'devia ter voltado em' : 'volta em'} ${formatDate(x.due)}` : ', sem data para voltar'}` : `Voltou em ${formatDate(x.returnedDay)}${free ? '' : x.paidDay ? `, pago em ${formatDate(x.paidDay)}${x.method ? `, ${METHOD_LABEL[x.method]}` : ', fora do caixa'}` : ', falta pagar'}`;
  return (
    <li className="wrap-row">{showOrder && <Link className="plain" to={`/ordens/${x.orderId}`}><Tag id={x.orderId} /></Link>}
      <div><strong>{x.provider}</strong>{showOrder && <span className="block">{x.device}, de {x.customerName}</span>}<span className="block">{x.description}, {money(x.costCents)}{!x.returnedDay && ' combinados'}</span><small className={late ? 'late' : undefined}>{state}</small></div>
      {!open && <div className="actions">
        {x.providerPhone && !x.returnedDay && <a className="btn quiet" target="_blank" rel="noreferrer" aria-label={`Perguntar a ${x.provider} no WhatsApp`} href={whatsappUrl(x.providerPhone, `Olá! Sobre o aparelho ${x.device}, da nossa ordem ${osNumber(x.orderId)}. ${x.description}. Já ficou pronto?`)}><MessageCircle aria-hidden />Perguntar</a>}
        {!x.returnedDay && <button className="btn quiet" onClick={() => setOpen('edit')}>Editar</button>}
        {(!x.paidDay || free || can('cash')) && <button className="btn quiet" disabled={busy} onClick={() => { if (confirm(x.paidDay && !free ? 'Desfazer o pagamento?' : x.returnedDay ? 'Desfazer a volta do aparelho?' : 'Cancelar este envio?')) void post('undo', {}, 'Desfeito'); }}>{x.returnedDay ? 'Desfazer' : 'Cancelar envio'}</button>}
        {!x.returnedDay ? <button className="btn primary" onClick={() => setOpen('return')}>Voltou</button> : !x.paidDay && can('cash') && <button className="btn primary" onClick={() => setOpen('pay')}>Pagar</button>}</div>}
      {open === 'edit' && <JobForm job={x} onClose={() => setOpen(null)} onSave={async (body) => { await onDone(await api<OrderDetail>('PUT', `/outsourced/${x.id}`, body)); setOpen(null); }} />}
      {open === 'return' && <form className="actions edit" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { await onDone(await api<OrderDetail>('POST', `/outsourced/${x.id}/return`, { costCents: readMoney(values, 'costCents') })); setOpen(null); }, 'Volta registrada'); }}>
        <Field label="Valor final em reais" name="costCents" inputMode="decimal" required autoFocus defaultValue={centsToInput(x.costCents)} hint="Entra como custo no relatório" error={error} />
        <button className="btn primary" disabled={busy}>Registrar volta</button><button type="button" className="btn" onClick={() => setOpen(null)}>Descartar</button></form>}
      {open === 'pay' && <form className="actions edit" onSubmit={(e) => { e.preventDefault(); const { method } = formValues(e.currentTarget); void post('pay', { method: method || null }, 'Pagamento registrado'); }}>
        <div className="field"><label htmlFor={`pay-${x.id}`}>Pagar {money(x.costCents)} em</label><select id={`pay-${x.id}`} name="method">{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}<option value="">Já foi pago por fora do caixa</option></select></div>
        <button className="btn primary end" disabled={busy}>Registrar pagamento</button><button type="button" className="btn end" onClick={() => setOpen(null)}>Descartar</button></form>}
      <Alert error={error} /></li>
  );
}

function JobForm({ job, onSave, onClose }: { job?: Outsourced; onSave: (body: object) => Promise<void>; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const suppliers = useGet<{ name: string; phone: string }[]>('/suppliers').data ?? [];
  const [phone, setPhone] = useState(job?.providerPhone ?? '');
  return (
    <form className="stack edit" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(() => onSave({ ...values, costCents: readMoney(values, 'costCents'), due: values.due || null }), job ? 'Envio alterado' : 'Envio registrado'); }}>
      {!job && <h3>Enviar para outra oficina</h3>}
      <div className="grid">
        <Field label="Oficina" name="provider" required maxLength={120} autoFocus list="providers" autoComplete="off" defaultValue={job?.provider} onChange={(e) => { const known = suppliers.find((s) => s.name === e.target.value); if (known?.phone) setPhone(known.phone); }} error={error} />
        <datalist id="providers">{suppliers.map((s) => <option key={s.name} value={s.name} />)}</datalist>
        <Field label="Telefone da oficina" name="phone" type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} error={error} />
        <Field label="Serviço pedido" name="description" required maxLength={300} placeholder="Reparo na placa" defaultValue={job?.description} error={error} />
        <Field label="Valor combinado em reais" name="costCents" inputMode="decimal" required defaultValue={centsToInput(job?.costCents ?? 0)} hint="Pode ser corrigido na volta" error={error} />
        <Field label="Deve voltar em" name="due" type="date" defaultValue={job?.due ?? ''} error={error} />
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>{job ? 'Salvar' : 'Registrar envio'}</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

// ---------- Aparelho reserva ----------
function LoanRow({ loan: l, showOrder, onDone }: { loan: Loan; showOrder?: boolean; onDone: (order: OrderDetail) => unknown }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState<'return' | 'due' | null>(null);
  const late = loanLate(l, today());
  return (
    <li className="wrap-row">{showOrder && <Link className="plain" to={`/ordens/${l.orderId}`}><Tag id={l.orderId} /></Link>}
      <div><strong>{l.loanerName}</strong>{showOrder && <span className="block">Com {l.customerName}, {l.customerPhone}</span>}
        <small className={late ? 'late' : undefined}>{l.returnedDay ? `Emprestado em ${formatDate(l.day)}, devolvido em ${formatDate(l.returnedDay)}` : `Emprestado ${ago(l.day)}${l.due ? `, ${l.due < today() ? 'devia ter voltado em' : 'volta em'} ${formatDate(l.due)}` : ''}${late && !(l.due && l.due < today()) ? ', e o conserto já acabou' : ''}`}</small>
        <small>{[l.signedAt ? `Termo assinado por ${l.signedName}` : !l.returnedDay && 'Termo sem assinatura', l.condition, l.accessories, l.returnedNote && `Na volta: ${l.returnedNote}`].filter(Boolean).join('. ')}</small></div>
      {!open && !(l.returnedDay && !l.signedAt) && <div className="actions"><Link className="btn quiet" to={`/emprestimos/${l.id}/termo`}><Printer aria-hidden />{l.signedAt ? 'Ver termo' : 'Termo e assinatura'}</Link>
        {!l.returnedDay && <><button className="btn quiet" onClick={() => setOpen('due')}>Mudar data</button><button className="btn primary" onClick={() => setOpen('return')}>Devolveu</button></>}</div>}
      {open === 'return' && <form className="actions edit" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { await onDone(await api<OrderDetail>('POST', `/loans/${l.id}/return`, values)); setOpen(null); }, 'Devolução registrada'); }}>
        <Field label="Como voltou" name="note" maxLength={300} autoFocus placeholder="Sem danos" hint="Só a equipe vê" error={error} /><button className="btn primary" disabled={busy}>Registrar devolução</button><button type="button" className="btn" onClick={() => setOpen(null)}>Descartar</button></form>}
      {open === 'due' && <form className="actions edit" onSubmit={(e) => { e.preventDefault(); const { due } = formValues(e.currentTarget); void run(async () => { await onDone(await api<OrderDetail>('PUT', `/loans/${l.id}`, { due: due || null })); setOpen(null); }, 'Data alterada'); }}>
        <Field label="Volta em" name="due" type="date" defaultValue={l.due ?? ''} error={error} /><button className="btn primary end" disabled={busy}>Salvar</button><button type="button" className="btn end" onClick={() => setOpen(null)}>Descartar</button></form>}
      <Alert error={error} /></li>
  );
}

function LoanForm({ order, onSaved, onClose }: { order: OrderDetail; onSaved: (o: OrderDetail) => void; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const { data, error: failed, reload } = useGet<Outside>('/outside');
  if (!data) return <Loading error={failed} retry={reload} />;
  const free = data.loaners.filter((d) => d.active && !d.loan);
  if (!free.length) return <div className="note split"><p>{data.loaners.some((d) => d.active) ? 'Todos os aparelhos reserva estão com clientes.' : 'Cadastre antes os aparelhos que a loja empresta.'}</p><div className="actions"><Link className="btn" to="/fora?aba=reservas">Ver reservas</Link><button className="btn" onClick={onClose}>Fechar</button></div></div>;
  return (
    <form className="stack edit" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => onSaved(await api('POST', `/orders/${order.id}/loans`, { ...values, loanerId: Number(values.loanerId), due: values.due || null })), 'Empréstimo registrado'); }}>
      <h3>Emprestar aparelho reserva</h3>
      <div className="grid">
        <div className="field"><label htmlFor="loaner">Aparelho</label><select id="loaner" name="loanerId" autoFocus>{free.map((d) => <option key={d.id} value={d.id}>{d.name}{d.serial && `, série ${d.serial}`}</option>)}</select></div>
        <Field label="Volta em" name="due" type="date" min={today()} defaultValue={order.dueDate && order.dueDate >= today() ? order.dueDate : ''} hint="Sem data, o aviso sai quando o conserto acabar" error={error} />
        <Field label="Estado do aparelho" name="condition" maxLength={300} placeholder="Riscos leves atrás" error={error} />
        <Field label="Acessórios" name="accessories" maxLength={300} placeholder="Carregador" error={error} />
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Emprestar</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

function LoanerForm({ loaner, onSaved, onClose }: { loaner?: Loaner; onSaved: (o: Outside) => void; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const save = (values: Record<string, string>, active: boolean) => run(async () => { onSaved(await api(loaner ? 'PUT' : 'POST', loaner ? `/loaners/${loaner.id}` : '/loaners', { ...values, active })); onClose(); }, 'Aparelho reserva salvo');
  return (
    <form className={loaner ? 'stack edit' : 'card stack'} onSubmit={(e) => { e.preventDefault(); void save(formValues(e.currentTarget), loaner?.active ?? true); }}>
      {!loaner && <h2>Novo aparelho reserva</h2>}
      <div className="grid"><Field label="Aparelho" name="name" required maxLength={120} autoFocus placeholder="Moto G22 azul" defaultValue={loaner?.name} error={error} />
        <Field label="Número de série ou IMEI" name="serial" maxLength={100} defaultValue={loaner?.serial} hint="Sai no termo" error={error} /><Field label="Observações" name="notes" maxLength={300} defaultValue={loaner?.notes} error={error} /></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Descartar</button>
        {loaner && !loaner.loan && <button type="button" className="btn" disabled={busy} onClick={(e) => void save(formValues(e.currentTarget.form!), !loaner.active)}>{loaner.active ? 'Tirar de uso' : 'Voltar a usar'}</button>}</div>
    </form>
  );
}

// ---------- Peça com defeito ----------
function ClaimRow({ claim: k, onDone }: { claim: Claim; onDone: (o: Outside) => void }) {
  const { can } = useSession();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<ClaimOutcome>('replaced');
  const post = (path: string, body: object, message: string) => run(async () => { onDone(await api('POST', `/claims/${k.id}/${path}`, body)); setOpen(false); }, message);
  const from = k.orderId ? <Link to={`/ordens/${k.orderId}`}>ordem {osNumber(k.orderId)}</Link> : k.saleId ? <Link to={`/vendas/${k.saleId}`}>venda {osNumber(k.saleId)}</Link> : 'estoque';
  return (
    <li className="wrap-row"><div><strong>{k.quantity > 1 && `${k.quantity} × `}{k.partName}</strong><span className="block">{k.reason}</span>
      <small>{formatDate(k.day)}, {from}, custo de {money(k.quantity * k.costCents)}{k.outcome ? `. ${CLAIM_OUTCOME_LABEL[k.outcome]}${k.outcome === 'credited' ? `, ${money(k.recoveredCents)}` : ''} em ${formatDate(k.resolvedDay!)}` : k.sentDay ? `. Enviada ao fornecedor ${ago(k.sentDay)}` : '. Ainda na loja'}</small></div>
      {can('stock') && !open && <div className="actions"><button className="btn quiet" disabled={busy} onClick={() => { if (confirm(k.outcome ? 'Desfazer o acerto com o fornecedor?' : 'Cancelar este registro de defeito?')) void post('undo', {}, 'Desfeito'); }}>{k.outcome ? 'Desfazer' : 'Cancelar'}</button>
        {!k.outcome && <><button className="btn quiet" disabled={busy} onClick={() => void post('sent', { sent: !k.sentDay }, k.sentDay ? 'Marcada como na loja' : 'Envio anotado')}>{k.sentDay ? 'Não foi enviada' : 'Já enviei'}</button><button className="btn" onClick={() => setOpen(true)}>Fornecedor respondeu</button></>}</div>}
      {open && <form className="actions edit" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { onDone(await api('POST', `/claims/${k.id}/resolve`, { outcome, creditCents: outcome === 'credited' ? readMoney(values, 'credit') : 0 })); setOpen(false); }, 'Resposta registrada'); }}>
        <div className="field"><label htmlFor={`outcome-${k.id}`}>O que o fornecedor fez</label><select id={`outcome-${k.id}`} autoFocus value={outcome} onChange={(e) => setOutcome(e.target.value as ClaimOutcome)}>{CLAIM_OUTCOMES.map((x) => <option key={x} value={x}>{CLAIM_OUTCOME_LABEL[x]}</option>)}</select></div>
        {outcome === 'credited' && <Field label="Crédito em reais" name="credit" inputMode="decimal" required defaultValue={centsToInput(k.quantity * k.costCents)} error={error} />}
        <button className="btn primary end" disabled={busy}>Salvar</button><button type="button" className="btn end" onClick={() => setOpen(false)}>Descartar</button>
        <small>{outcome === 'replaced' ? 'A peça nova entra no estoque.' : outcome === 'credited' ? 'O crédito aparece no relatório como recuperado.' : 'O custo fica como perda.'}</small></form>}
      <Alert error={error} /></li>
  );
}

/** As peças usadas em um conserto já saíram do estoque. As outras saem agora. */
function ClaimForm<T>({ orderId = null, used = [], onSaved, onClose }: { orderId?: number | null; used?: { id: number; name: string }[]; onSaved: (result: T) => void; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const parts = useGet<Part[]>('/parts');
  return (
    <form className="stack edit" onSubmit={(e) => {
      e.preventDefault();
      const { part = '', quantity, reason } = formValues(e.currentTarget);
      void run(async () => onSaved(await api('POST', '/claims', { orderId, partId: Number(part.slice(1)), fromStock: part.startsWith('s'), quantity: Number(quantity), reason })), 'Defeito registrado');
    }}>
      <h3>Registrar peça com defeito</h3>
      <div className="grid">
        <div className="field"><label htmlFor="claim-part">Peça</label><select id="claim-part" name="part" required autoFocus key={parts.data ? 'pronto' : 'carregando'}><option value="">Escolha…</option>
          {used.length > 0 && <optgroup label="Já usadas no conserto">{used.map((p) => <option key={p.id} value={`u${p.id}`}>{p.name}</option>)}</optgroup>}
          <optgroup label="Saem do estoque agora">{parts.data?.filter((p) => p.quantity > 0).map((p) => <option key={p.id} value={`s${p.id}`}>{p.name} ({p.quantity})</option>)}</optgroup></select></div>
        <Field label="Quantidade" name="quantity" type="number" min={1} max={9999} required defaultValue={1} error={error} />
        <Field label="Defeito" name="reason" required maxLength={200} placeholder="Mancha na tela" error={error} />
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Registrar</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

// ---------- Na ordem ----------
interface OrderClaimProps { order: OrderDetail; onSaved: (o: OrderDetail) => void; onClose: () => void }
const usedParts = (...orders: OrderDetail[]) => [...new Map(orders.flatMap((o) => o.items).filter((i) => i.partId !== null && i.chosen).map((i) => [i.partId!, { id: i.partId!, name: i.description }])).values()];
/** Na garantia, a peça com defeito costuma ser a do primeiro conserto. */
const OrderClaim = (props: OrderClaimProps) => (props.order.warrantyOf ? <WarrantyClaim {...props} originalId={props.order.warrantyOf} /> : <ClaimForm<OrderDetail> orderId={props.order.id} used={usedParts(props.order)} onClose={props.onClose} onSaved={props.onSaved} />);
function WarrantyClaim({ order, originalId, onSaved, onClose }: OrderClaimProps & { originalId: number }) {
  const { data, error, reload } = useGet<OrderDetail>(`/orders/${originalId}`);
  return data ? <ClaimForm<OrderDetail> orderId={order.id} used={usedParts(data, order)} onClose={onClose} onSaved={onSaved} /> : <Loading error={error} retry={reload} />;
}

export function OrderOutside({ order, onChange }: { order: OrderDetail; onChange: (o: OrderDetail) => void }) {
  const { can } = useSession();
  const [open, setOpen] = useState<'job' | 'loan' | 'claim' | null>(null);
  const closed = order.status === 'delivered' || order.status === 'canceled';
  const { outsourced, loans, claims } = order;
  if (closed && !outsourced.length && !loans.length && !claims.length && !order.items.some((i) => i.partId)) return null;
  const saved = (o: OrderDetail) => { onChange(o); setOpen(null); };
  return (
    <section className="card stack"><h2>Fora da loja</h2>
      {outsourced.length + loans.length + claims.length === 0 && !open && <p className="muted">Use quando o aparelho for para outra oficina, o cliente levar um reserva ou uma peça vier com defeito.</p>}
      {outsourced.length > 0 && <><h3>Outra oficina</h3><ul className="team">{outsourced.map((x) => <Job key={x.id} job={x} onDone={onChange} />)}</ul></>}
      {loans.length > 0 && <><h3>Aparelho reserva</h3><ul className="team">{loans.map((l) => <LoanRow key={l.id} loan={l} onDone={onChange} />)}</ul></>}
      {claims.length > 0 && <><h3>Peças com defeito</h3><ul className="team">{claims.map((k) => <li key={k.id}><div><strong>{k.quantity > 1 && `${k.quantity} × `}{k.partName}</strong><small>{k.reason}. {k.outcome ? CLAIM_OUTCOME_LABEL[k.outcome] : `Aguardando ${k.supplier || 'o fornecedor'}`}</small></div><Link className="btn quiet" to="/fora?aba=defeitos">Acompanhar</Link></li>)}</ul></>}
      {open === 'job' && <JobForm onClose={() => setOpen(null)} onSave={async (body) => saved(await api('POST', `/orders/${order.id}/outsourced`, body))} />}
      {open === 'loan' && <LoanForm order={order} onClose={() => setOpen(null)} onSaved={saved} />}
      {open === 'claim' && <OrderClaim order={order} onClose={() => setOpen(null)} onSaved={saved} />}
      {!open && <div className="actions">{!closed && !outsourced.some((x) => !x.returnedDay) && <button className="btn" onClick={() => setOpen('job')}>Enviar para outra oficina</button>}
        {!closed && <button className="btn" onClick={() => setOpen('loan')}>Emprestar reserva</button>}
        {can('stock') && order.status !== 'canceled' && <button className="btn" onClick={() => setOpen('claim')}>Peça com defeito</button>}</div>}
    </section>
  );
}

// ---------- Página ----------
const TABS = [['oficina', 'Outra oficina'], ['reservas', 'Aparelhos reserva'], ['defeitos', 'Peças com defeito']] as const;
const Section = ({ title, count, children }: { title: string; count?: ReactNode; children: ReactNode }) => <section className="card stack"><div className="split"><h2>{title}</h2>{count && <strong className="total">{count}</strong>}</div>{children}</section>;

export function OutsidePage() {
  const { can, shop } = useSession();
  const { data, error, reload, setData } = useGet<Outside>('/outside');
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([key]) => key === params.get('aba'))?.[0] ?? 'oficina';
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  if (!data) return <Loading error={error} retry={reload} />;
  const lent = data.loaners.filter((d) => d.loan);
  const counts = { oficina: data.outsourced.length, reservas: lent.length, defeitos: data.claims.length };
  const away = data.outsourced.filter((x) => !x.returnedDay);
  const unpaid = data.outsourced.filter((x) => x.returnedDay);
  return (
    <>
      <PageHead title="Fora da loja" subtitle="O que saiu e precisa voltar: aparelhos em outra oficina, reservas emprestados e peças com defeito.">
        {tab !== 'oficina' && can('stock') && !adding && <button className="btn primary" onClick={() => setAdding(true)}><Plus aria-hidden />{tab === 'reservas' ? 'Cadastrar aparelho reserva' : 'Registrar defeito'}</button>}</PageHead>
      <div className="filters">{TABS.map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => { setParams({ aba: key }, { replace: true }); setAdding(false); setEditing(null); }}>{label} <b>{counts[key]}</b></button>)}</div>
      {tab === 'oficina' && <>
        {!data.outsourced.length && <Empty icon={<Replace />}><p>Nenhum aparelho em outra oficina. O envio é registrado na ordem, em Fora da loja.</p></Empty>}
        {away.length > 0 && <Section title="Esperando voltar" count={away.length}><ul className="team">{away.map((x) => <Job key={x.id} job={x} showOrder onDone={reload} />)}</ul></Section>}
        {unpaid.length > 0 && <Section title="Já voltou, falta pagar" count={money(unpaid.reduce((n, x) => n + x.costCents, 0))}><ul className="team">{unpaid.map((x) => <Job key={x.id} job={x} showOrder onDone={reload} />)}</ul></Section>}
        {data.history.outsourced.length > 0 && <details><summary>Últimos encerrados</summary><ul className="card team">{data.history.outsourced.map((x) => <Job key={x.id} job={x} showOrder onDone={reload} />)}</ul></details>}</>}
      {tab === 'reservas' && <>
        {adding && <LoanerForm onSaved={setData} onClose={() => setAdding(false)} />}
        {!data.loaners.length && !adding && <Empty icon={<Smartphone />}><p>Cadastre os aparelhos que a loja empresta durante o conserto. O empréstimo é feito na ordem do cliente, com termo para assinar.</p></Empty>}
        {lent.length > 0 && <Section title="Com clientes" count={lent.length}><ul className="team">{lent.map((d) => <LoanRow key={d.id} loan={d.loan!} showOrder onDone={reload} />)}</ul></Section>}
        {data.loaners.length > 0 && <Section title="Aparelhos da loja" count={data.loaners.length}><ul className="team">{data.loaners.map((d) => <li key={d.id}>{editing === d.id ? <LoanerForm loaner={d} onSaved={setData} onClose={() => setEditing(null)} /> : <>
          <div><strong>{d.name}</strong><small>{[d.serial && `Série ${d.serial}`, d.notes].filter(Boolean).join('. ')}</small></div>
          <span className={d.loan ? 'status s-awaiting_approval' : d.active ? 'status s-ready' : 'status'}>{d.loan ? 'Emprestado' : d.active ? 'Na loja' : 'Fora de uso'}</span>
          {can('stock') && <button className="btn" aria-label={`Editar ${d.name}`} onClick={() => setEditing(d.id)}>Editar</button>}</>}</li>)}</ul></Section>}</>}
      {tab === 'defeitos' && <>
        {adding && <div className="card"><ClaimForm<Outside> onClose={() => setAdding(false)} onSaved={(o) => { setData(o); setAdding(false); }} /></div>}
        {!data.claims.length && !adding && <Empty icon={<PackageX />}><p>Nenhuma peça para acertar com fornecedor. O defeito é registrado aqui, na ordem ou na devolução de uma venda.</p></Empty>}
        {[...Map.groupBy(data.claims, (k) => k.supplier)].map(([supplier, claims]) => <Section key={supplier} title={supplier || 'Sem fornecedor'} count={money(claims.reduce((n, k) => n + k.quantity * k.costCents, 0))}>
          <ul className="team">{claims.map((k) => <ClaimRow key={k.id} claim={k} onDone={setData} />)}</ul>
          {supplier && <div><a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(claims[0]!.supplierPhone, [`Olá! Aqui é da ${shop.name}. Temos ${claims.length === 1 ? 'esta peça' : 'estas peças'} com defeito para troca ou crédito:`, ...claims.map((k) => `${k.quantity} × ${k.partName}: ${k.reason}`)].join('\n'))}><MessageCircle aria-hidden />Pedir troca no WhatsApp</a></div>}</Section>)}
        {data.history.claims.length > 0 && <details><summary>Últimos acertos</summary><ul className="card team">{data.history.claims.map((k) => <ClaimRow key={k.id} claim={k} onDone={setData} />)}</ul></details>}</>}
    </>
  );
}

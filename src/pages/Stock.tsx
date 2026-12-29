import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { money, type Part, type StockMovement } from '../../shared/domain.ts';
import { api, ApiError, centsToInput, formatDateTime, formValues, osNumber, readMoney, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading } from '../ui.tsx';

const isLow = (p: Part) => p.active && p.quantity <= p.minQuantity;

export function Stock() {
  const { data, error, reload } = useGet<Part[]>('/parts');
  const [term, setTerm] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const low = data?.filter(isLow).length ?? 0;
  const shown = data?.filter((p) => (!onlyLow || isLow(p)) && `${p.name} ${p.sku}`.toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <>
      <div className="page-head"><h1>Estoque</h1>{open !== 'new' && <button className="btn primary" onClick={() => setOpen('new')}>Cadastrar peça</button>}</div>
      {open === 'new' && <PartForm onClose={() => setOpen(null)} onSaved={async () => { await reload(); setOpen(null); }} />}
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar peças" placeholder="Nome ou código" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
      {low > 0 && <div className="filters"><button aria-pressed={onlyLow} onClick={() => setOnlyLow(!onlyLow)}>Precisa repor <b>{low}</b></button></div>}
      {!shown ? <Loading error={error} retry={reload} /> : shown.length ? <ul className="card team">{shown.map((p) => (
        <li key={p.id}>{open === p.id ? <PartDetail part={p} onClose={() => setOpen(null)} onSaved={reload} /> : <>
          <div><strong>{p.name}</strong><small>{[p.sku, `venda ${money(p.priceCents)}`, `custo ${money(p.costCents)}`].filter(Boolean).join(', ')}</small></div>
          {!p.active ? <span className="status">Fora de uso</span> : isLow(p) && <span className="status s-awaiting_approval">Repor</span>}
          <strong className="total" aria-label={`${p.quantity} em estoque`}>{p.quantity}</strong>
          <button className="btn" onClick={() => setOpen(p.id)} aria-label={`Abrir ${p.name}`}>Abrir</button></>}</li>
      ))}</ul> : <div className="empty"><p>{data?.length ? 'Nenhuma peça encontrada.' : 'Cadastre as peças que você costuma usar nos consertos.'}</p></div>}
    </>
  );
}

function PartForm({ part, onClose, onSaved }: { part?: Part; onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const save = (values: Record<string, string>, active: boolean) => run(async () => {
    const body = { name: values.name, sku: values.sku, minQuantity: Number(values.minQuantity), costCents: readMoney(values, 'costCents'), priceCents: readMoney(values, 'priceCents'), active };
    await (part ? api('PUT', `/parts/${part.id}`, body) : api('POST', '/parts', { ...body, quantity: Number(values.quantity) }));
    await onSaved();
  });
  return (
    <form className={part ? 'stack' : 'card stack'} onSubmit={(e) => { e.preventDefault(); void save(formValues(e.currentTarget), part?.active ?? true); }}>
      {!part && <h2>Nova peça</h2>}
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={200} defaultValue={part?.name} error={error} />
        <Field label="Código" name="sku" maxLength={60} defaultValue={part?.sku} error={error} />
        {!part && <Field label="Quantidade atual" name="quantity" type="number" min={0} required defaultValue={0} error={error} />}
        <Field label="Avisar quando chegar a" name="minQuantity" type="number" min={0} required defaultValue={part?.minQuantity ?? 1} error={error} />
        <Field label="Custo em reais" name="costCents" inputMode="decimal" required defaultValue={centsToInput(part?.costCents ?? 0)} error={error} />
        <Field label="Preço de venda em reais" name="priceCents" inputMode="decimal" required defaultValue={centsToInput(part?.priceCents ?? 0)} error={error} />
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Fechar</button>
        {part && <button type="button" className="btn" disabled={busy} onClick={(e) => save(formValues(e.currentTarget.form!), !part.active)}>{part.active ? 'Tirar de uso' : 'Voltar a usar'}</button>}</div>
    </form>
  );
}

function PartDetail({ part, onClose, onSaved }: { part: Part; onClose: () => void; onSaved: () => Promise<void> }) {
  const history = useGet<StockMovement[]>(`/parts/${part.id}/movements`);
  const { busy, error, run } = useAction();
  return (
    <div className="stack edit">
      <PartForm part={part} onClose={onClose} onSaved={onSaved} />
      <h3>Movimentar estoque: {part.quantity} em mãos</h3>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = formValues(form);
        const sign = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'out' ? -1 : 1;
        void run(async () => {
          const quantity = Number(values.delta);
          if (!Number.isInteger(quantity) || quantity < 1) throw new ApiError(0, 'Informe a quantidade.', { delta: 'Informe um número inteiro.' });
          await api('POST', `/parts/${part.id}/movements`, { delta: sign * quantity, reason: values.reason });
          form.reset();
          await Promise.all([onSaved(), history.reload()]);
        });
      }}>
        <div className="grid">
          <Field label="Quantidade" name="delta" type="number" min={1} required error={error} />
          <Field label="Motivo" name="reason" required maxLength={200} placeholder="Compra, perda, contagem" error={error} />
        </div>
        <div className="actions"><button className="btn" value="in" disabled={busy}>Dar entrada</button><button className="btn" value="out" disabled={busy}>Dar saída</button></div>
        <Alert error={error} />
      </form>
      {!history.data ? <Loading error={history.error} retry={history.reload} /> : history.data.length > 0 && <ol className="events">{history.data.map((m) => (
        <li key={m.id}><p><strong>{m.delta > 0 ? `+${m.delta}` : m.delta}</strong> {m.reason} {m.orderId && <Link to={`/ordens/${m.orderId}`}>{osNumber(m.orderId)}</Link>}</p><small>{formatDateTime(m.createdAt)}, {m.author}</small></li>
      ))}</ol>}
    </div>
  );
}

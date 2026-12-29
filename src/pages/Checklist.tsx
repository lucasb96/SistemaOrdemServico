import { useState } from 'react';
import { type Check, CHECK_LABEL, CHECK_RESULT_LABEL, CHECK_RESULTS, type CheckResult, type Checklist, CHECKS, type OrderDetail } from '../../shared/domain.ts';
import { api, formValues, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

/** Lê os campos do formulário. Devolve null se nada foi testado. */
export function readChecklist(values: Record<string, string>): Checklist | null {
  const list = Object.fromEntries(CHECKS.map((k) => [k, (values[`check-${k}`] ?? 'untested') as CheckResult])) as Checklist;
  return CHECKS.every((k) => list[k] === 'untested') ? null : list;
}

export function ChecklistFields({ value }: { value?: Checklist | null }) {
  return <div className="checks">{CHECKS.map((k: Check) => (
    <fieldset key={k}><legend>{CHECK_LABEL[k]}</legend>
      <div className="segments">{CHECK_RESULTS.map((r) => (
        <label key={r}><input type="radio" name={`check-${k}`} value={r} defaultChecked={(value?.[k] ?? 'untested') === r} /><span>{CHECK_RESULT_LABEL[r]}</span></label>
      ))}</div>
    </fieldset>
  ))}</div>;
}

export function ChecklistView({ value }: { value: Checklist }) {
  return <ul className="check-list">{CHECKS.map((k) => <li key={k}><span>{CHECK_LABEL[k]}</span><strong className={`check-${value[k]}`}>{CHECK_RESULT_LABEL[value[k]]}</strong></li>)}</ul>;
}

export function OrderChecklist({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const closed = order.status === 'delivered' || order.status === 'canceled';
  if (!order.checklist && closed) return null;
  if (!editing) return (
    <section className="card stack">
      <div className="split"><h2>Verificação na entrada</h2>{!closed && <button className="btn" onClick={() => setEditing(true)}>{order.checklist ? 'Corrigir' : 'Preencher'}</button>}</div>
      {order.checklist ? <ChecklistView value={order.checklist} /> : <p className="muted">Nada foi testado na entrada.</p>}
    </section>
  );
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const list = readChecklist(formValues(e.currentTarget)) ?? Object.fromEntries(CHECKS.map((k) => [k, 'untested']));
      void run(async () => { onChange(await api('PUT', `/orders/${order.id}/checklist`, list)); setEditing(false); });
    }}>
      <h2>Verificação na entrada</h2>
      {order.checklist && <p className="muted">O cliente vê no histórico o que for alterado.</p>}
      <ChecklistFields value={order.checklist} />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div>
    </form>
  );
}

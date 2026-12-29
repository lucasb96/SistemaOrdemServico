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

const Result = ({ value }: { value: CheckResult }) => <strong className={`check-${value}`}>{CHECK_RESULT_LABEL[value]}</strong>;
/** Só a entrada, ou a entrada e a saída lado a lado. */
export function ChecklistView({ value, out }: { value: Checklist | null; out?: Checklist | null }) {
  if (!out) return value && <ul className="check-list">{CHECKS.map((k) => <li key={k}><span>{CHECK_LABEL[k]}</span><Result value={value[k]} /></li>)}</ul>;
  return <table className="lines compare"><thead><tr><th>Teste</th><th>Entrada</th><th>Saída</th></tr></thead>
    <tbody>{CHECKS.map((k) => <tr key={k}><td>{CHECK_LABEL[k]}</td><td><Result value={value?.[k] ?? 'untested'} /></td><td><Result value={out[k]} /></td></tr>)}</tbody></table>;
}
export const checklistTitle = (o: { checklistOut: Checklist | null }) => (o.checklistOut ? 'Verificação na entrada e na saída' : 'Verificação na entrada');
/** Funcionava quando chegou e não funciona agora. */
const worse = (o: OrderDetail) => CHECKS.filter((k) => o.checklist?.[k] === 'ok' && o.checklistOut?.[k] === 'fail');

export function OrderChecklist({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState<'in' | 'out' | null>(null);
  const closed = order.status === 'delivered' || order.status === 'canceled';
  if (!order.checklist && !order.checklistOut && closed) return null;
  const leaving = !closed && ['repairing', 'ready', 'rejected'].includes(order.status);
  const broken = worse(order);
  if (!editing) return (
    <section id="verificacao" className="card stack">
      <div className="split"><h2>{checklistTitle(order)}</h2>{!closed && <button className="btn" onClick={() => setEditing('in')}>{order.checklist ? 'Corrigir entrada' : 'Preencher'}</button>}</div>
      {order.checklist || order.checklistOut ? <ChecklistView value={order.checklist} out={order.checklistOut} /> : <p className="muted">Nada foi testado na entrada.</p>}
      {broken.length > 0 && <p className="alert" role="alert">Funcionava na entrada e está com defeito agora: {broken.map((k) => CHECK_LABEL[k].toLowerCase()).join(', ')}.</p>}
      {leaving && (order.checklistOut ? <div><button className="btn" onClick={() => setEditing('out')}>Refazer verificação da saída</button></div>
        : <div className="next"><p>Repita os testes antes de entregar.</p><button className="btn primary" onClick={() => setEditing('out')}>Verificar a saída</button></div>)}
    </section>
  );
  const out = editing === 'out';
  return (
    <form id="verificacao" className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const list = readChecklist(formValues(e.currentTarget)) ?? Object.fromEntries(CHECKS.map((k) => [k, 'untested']));
      void run(async () => { onChange(await api('PUT', `/orders/${order.id}/checklist${out ? '/out' : ''}`, list)); setEditing(null); }, 'Verificação salva');
    }}>
      <h2>{out ? 'Verificação na saída' : 'Verificação na entrada'}</h2>
      {out ? <p className="muted">O cliente vê o resultado ao lado do que foi testado na entrada.</p> : order.checklist && <p className="muted">O cliente vê no histórico o que for alterado.</p>}
      <ChecklistFields value={out ? order.checklistOut : order.checklist} />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setEditing(null)}>Descartar</button></div>
    </form>
  );
}

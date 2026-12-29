import { useState } from 'react';
import { type GoalReport, type Goals, money } from '../../shared/domain.ts';
import { api, centsToInput, formatDate, formValues, readMoney, today, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading } from '../ui.tsx';

const ROWS: [keyof Goals, string, (n: number) => string][] = [['revenueCents', 'Faturamento', money], ['profitCents', 'Lucro', money], ['orders', 'Ordens entregues', String]];
const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

export function GoalCard() {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const { data, error, reload } = useGet<GoalReport>(`/admin/goals?month=${month}`);
  const action = useAction();
  const [editing, setEditing] = useState(false);
  if (!data) return <section className="card"><Loading error={error} retry={reload} /></section>;
  const { goals, current, previous } = data;
  return (
    <section className="card stack goals">
      <div className="split"><h2>Resultado de {monthName(data.month)}</h2><div className="actions"><input type="month" aria-label="Mês" max={today().slice(0, 7)} value={month} onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && setMonth(e.target.value)} />
        {!editing && <button className="btn" onClick={() => setEditing(true)}>Definir metas</button>}</div></div>
      {editing && <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const v = formValues(e.currentTarget);
        void action.run(async () => { await api('PUT', '/admin/goals', { revenueCents: readMoney(v, 'revenueCents'), profitCents: readMoney(v, 'profitCents'), orders: Number(v.orders) }); await reload(); setEditing(false); }, 'Metas salvas');
      }}>
        <div className="grid"><Field label="Faturamento por mês em reais" name="revenueCents" inputMode="decimal" required defaultValue={centsToInput(goals.revenueCents)} error={action.error} />
          <Field label="Lucro por mês em reais" name="profitCents" inputMode="decimal" required defaultValue={centsToInput(goals.profitCents)} error={action.error} />
          <Field label="Ordens entregues por mês" name="orders" type="number" min={0} max={99999} required defaultValue={goals.orders} error={action.error} /></div>
        <p className="muted">Use 0 para ficar sem aquela meta.</p>
        <Alert error={action.error} />
        <div className="actions"><button className="btn primary" disabled={action.busy}>Salvar metas</button><button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div>
      </form>}
      <div className="goal-grid">{ROWS.map(([key, label, show]) => {
        const difference = current[key] - previous[key];
        // Porcentagem sobre zero ou sobre prejuízo não diz nada.
        const percent = previous[key] > 0 ? ` (${difference > 0 ? '+' : '−'}${Math.round((Math.abs(difference) / previous[key]) * 100)}%)` : '';
        const reached = goals[key] ? Math.max(0, Math.floor((current[key] / goals[key]) * 100)) : 0;
        return <div key={key} className="stack tight"><h3>{label}</h3><strong className="goal-value">{show(current[key])}</strong>
          {goals[key] > 0 && <div><span className="bar"><i style={{ width: `${Math.min(100, reached)}%` }} /></span><small>{reached >= 100 ? `Meta de ${show(goals[key])} atingida` : `${reached}% da meta de ${show(goals[key])}`}</small></div>}
          <small className={difference < 0 ? 'diff-down' : difference > 0 ? 'diff-up' : undefined}>{difference ? `${show(Math.abs(difference))} ${difference > 0 ? 'a mais' : 'a menos'}${percent}` : 'Igual ao mês anterior'}</small><small>Mês anterior: {show(previous[key])}</small></div>;
      })}</div>
      <p className="muted">{data.running ? `De 1 a ${Number(data.to.slice(8))} deste mês, comparado com o mês anterior até ${formatDate(data.previousTo)}.` : 'Os dois meses inteiros.'}</p>
    </section>
  );
}

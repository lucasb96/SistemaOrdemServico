import { useId, useState } from 'react';
import type { OrderDetail, Unlock } from '../../shared/domain.ts';
import { api, ApiError, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

const DOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const at = (dot: number) => ({ x: ((dot - 1) % 3) * 40 + 20, y: Math.floor((dot - 1) / 3) * 40 + 20 });
const Lines = ({ value }: { value: string }) => <polyline points={[...value].map((d) => { const p = at(Number(d)); return `${p.x},${p.y}`; }).join(' ')} />;

function Pattern({ value, onChange }: { value: string; onChange?: (value: string) => void }) {
  return (
    <div className="pattern" role="group" aria-label={onChange ? 'Toque nos pontos na ordem do desenho' : `Desenho: ${[...value].join(', ')}`}>
      <svg viewBox="0 0 120 120" aria-hidden><Lines value={value} /></svg>
      {DOTS.map((dot) => {
        const order = value.indexOf(String(dot)) + 1;
        return onChange ? <button key={dot} type="button" aria-label={`Ponto ${dot}${order ? `, ${order}º do desenho` : ''}`} aria-pressed={!!order} onClick={() => { if (!order) onChange(value + dot); }}>{order || ''}</button>
          : <span key={dot} className={order ? 'on' : undefined} aria-hidden>{order || ''}</span>;
      })}
    </div>
  );
}

/** Um desenho incompleto conta como erro, para não ser gravado sem querer. */
export function checkUnlock(unlock: Unlock | null): Unlock | null {
  if (!unlock?.value.trim()) return null;
  if (unlock.kind === 'pattern' && unlock.value.length < 4) throw new ApiError(0, 'O desenho da senha precisa de pelo menos 4 pontos.');
  return unlock;
}

export function UnlockFields({ value, onChange }: { value: Unlock | null; onChange: (value: Unlock | null) => void }) {
  const id = useId();
  return (
    <div className="stack">
      <div className="field half"><label htmlFor={`${id}-kind`}>Tipo de bloqueio</label>
        <select id={`${id}-kind`} value={value?.kind ?? ''} onChange={(e) => onChange(e.target.value ? { kind: e.target.value as Unlock['kind'], value: '' } : null)}>
          <option value="">Sem senha ou não informada</option><option value="text">PIN ou senha</option><option value="pattern">Desenho</option></select></div>
      {value?.kind === 'text' && <div className="field half"><label htmlFor={`${id}-value`}>PIN ou senha</label>
        <input id={`${id}-value`} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} value={value.value} onChange={(e) => onChange({ kind: 'text', value: e.target.value })} /></div>}
      {value?.kind === 'pattern' && <><p className="muted">Toque nos pontos na ordem do desenho.</p><Pattern value={value.value} onChange={(v) => onChange({ kind: 'pattern', value: v })} />
        <div><button type="button" className="btn" disabled={!value.value} onClick={() => onChange({ kind: 'pattern', value: '' })}>Recomeçar desenho</button></div></>}
    </div>
  );
}

export function OrderUnlock({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState<Unlock | null | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  if (order.status === 'delivered' || order.status === 'canceled') return null;
  const save = (unlock: Unlock | null) => run(async () => { onChange(await api('PUT', `/orders/${order.id}/unlock`, { unlock: checkUnlock(unlock) })); setDraft(undefined); setVisible(false); });
  return (
    <section className="card stack">
      <h2>Senha do aparelho</h2>
      {draft !== undefined ? <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(draft); }}>
        <UnlockFields value={draft} onChange={setDraft} />
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={() => setDraft(undefined)}>Descartar</button></div>
      </form> : <>
        {!order.unlock ? <p className="muted">Não informada.</p> : !visible ? <p>{order.unlock.kind === 'pattern' ? 'Desenho registrado' : 'PIN ou senha registrada'}.</p>
          : order.unlock.kind === 'pattern' ? <Pattern value={order.unlock.value} /> : <p className="secret">{order.unlock.value}</p>}
        <div className="actions">
          {order.unlock && <button className="btn" aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? 'Esconder' : 'Mostrar'}</button>}
          <button className="btn" onClick={() => setDraft(order.unlock)}>{order.unlock ? 'Alterar' : 'Registrar'}</button>
          {order.unlock && <button className="btn" disabled={busy} onClick={() => { if (confirm('Apagar a senha do aparelho?')) void save(null); }}>Apagar</button>}</div>
        <p className="muted">O cliente não vê a senha aqui. Ela é apagada quando a ordem é entregue ou cancelada.</p>
      </>}
      <Alert error={error} />
    </section>
  );
}

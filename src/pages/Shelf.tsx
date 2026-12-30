import { MapPin } from 'lucide-react';
import { useState } from 'react';
import type { OrderDetail } from '../../shared/domain.ts';
import { api, type ApiError, formValues, useAction, useGet } from '../lib.ts';
import { Alert, Field } from '../ui.tsx';

/** Sugere os lugares já usados, para todos escreverem igual. */
export function ShelfField({ value, error, autoFocus = false }: { value?: string; error: ApiError | null; autoFocus?: boolean }) {
  const { data } = useGet<string[]>('/shelves');
  return <><Field label="Onde fica guardado" name="shelf" list="shelves" maxLength={60} autoComplete="off" autoFocus={autoFocus} defaultValue={value} hint="Prateleira, caixa ou gaveta" error={error} />
    <datalist id="shelves">{data?.map((s) => <option key={s} value={s} />)}</datalist></>;
}

export function OrderShelf({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  if (order.status === 'delivered') return null;
  if (!editing) return <div className="split shelf"><span className="with-icon"><MapPin aria-hidden />{order.shelf ? <span>Guardado em <strong>{order.shelf}</strong></span> : <span className="muted">Lugar não anotado</span>}</span><button className="btn quiet" onClick={() => setEditing(true)}>{order.shelf ? 'Mudar lugar' : 'Anotar lugar'}</button></div>;
  return (
    <form className="stack tight" onSubmit={(e) => { e.preventDefault(); const { shelf } = formValues(e.currentTarget); void run(async () => { onChange(await api('PUT', `/orders/${order.id}/shelf`, { shelf })); setEditing(false); }, 'Lugar salvo'); }}>
      <ShelfField value={order.shelf} error={error} autoFocus />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar lugar</button><button type="button" className="btn" onClick={() => setEditing(false)}>Descartar</button></div>
    </form>
  );
}

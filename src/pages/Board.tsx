import { ClipboardList } from 'lucide-react';
import { type DragEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BOARD, type BoardOrder, MANUAL_STATUSES, type ManualStatus, STATUS_LABEL, statusBlock } from '../../shared/domain.ts';
import { ago, api, daysSince, deviceName, formatDate, isLate, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead, StatusBadge, Tag } from '../ui.tsx';

/** Entregar e cancelar pedem conferência, então continuam na página da ordem. */
const TARGETS = MANUAL_STATUSES.filter((s) => s !== 'delivered' && s !== 'canceled');
const targetsOf = (o: BoardOrder) => TARGETS.filter((s) => s !== o.status && !statusBlock(o.quoteStatus, s));

export function Board() {
  const [params, setParams] = useSearchParams();
  const mine = params.get('minhas') === '1';
  const { data, error, reload } = useGet<BoardOrder[]>(`/board${mine ? '?mine=1' : ''}`);
  const { busy, error: failed, run } = useAction();
  const [dragged, setDragged] = useState<BoardOrder | null>(null);
  const [over, setOver] = useState('');
  const move = (o: BoardOrder, status: ManualStatus) => run(async () => { await api('POST', `/orders/${o.id}/status`, { status }); await reload(); },
    status === 'waiting_part' ? 'Aguardando peça. Abra a ordem para anotar qual é.' : `${deviceName(o)}: ${STATUS_LABEL[status].toLowerCase()}`);
  const accepts = (column: (typeof BOARD)[number]) => dragged && targetsOf(dragged).find((s) => column.statuses.includes(s));
  return (
    <>
      <PageHead title="Quadro de ordens" subtitle="Arraste para mudar a etapa, ou use a lista em cada cartão."><Link className="btn" to="/ordens">Ver em lista</Link></PageHead>
      <div className="filters"><button aria-pressed={mine} onClick={() => setParams(mine ? {} : { minhas: '1' }, { replace: true })}>Só as minhas</button></div>
      <Alert error={failed} />
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <Empty icon={<ClipboardList />}><p>{mine ? 'Nenhuma ordem aberta sob sua responsabilidade.' : 'Nenhuma ordem aberta.'}</p></Empty> : (
        <div className="kanban" aria-busy={busy}>{BOARD.map((column) => {
          const list = data.filter((o) => column.statuses.includes(o.status));
          const target = accepts(column);
          const drag = target ? {
            onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(column.key); }, onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(''); },
            onDrop: (e: DragEvent) => { e.preventDefault(); const o = dragged!; setOver(''); setDragged(null); void move(o, target); },
          } : {};
          return (
            <section key={column.key} className={[target && 'can-drop', over === column.key && 'over'].filter(Boolean).join(' ')} {...drag}>
              <h2>{column.label}<b aria-label={`${list.length} ${list.length === 1 ? 'ordem' : 'ordens'}`}>{list.length}</b></h2>
              <ul>{list.map((o) => {
                const targets = targetsOf(o);
                const late = isLate(o);
                return (
                  <li key={o.id} className={dragged?.id === o.id ? 'dragged' : undefined} draggable={targets.length > 0 && !busy} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(o.id)); setDragged(o); }} onDragEnd={() => { setDragged(null); setOver(''); }}>
                    <Link className="plain" draggable={false} to={`/ordens/${o.id}`}><Tag id={o.id} /><strong>{deviceName(o)}</strong></Link>
                    <small>{o.customerName}</small>
                    {column.statuses.length > 1 && <StatusBadge status={o.status} />}
                    {o.dueDate && o.status !== 'ready' && <small className={late ? 'late' : undefined}>{late ? 'Era para' : 'Para'} {formatDate(o.dueDate).slice(0, 5)}</small>}
                    <small>{[daysSince(o.since) > 0 && `Nesta etapa ${ago(o.since)}`, o.technicianName, o.shelf].filter(Boolean).join(', ')}</small>
                    {targets.length > 0 && <select aria-label={`Mudar a etapa da ordem ${o.id}`} value="" disabled={busy} onChange={(e) => void move(o, e.target.value as ManualStatus)}><option value="">Mover para…</option>{targets.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>}
                  </li>);
              })}</ul>
            </section>);
        })}</div>
      )}
    </>
  );
}

import { useState } from 'react';
import { AUDIT_AREAS, AUDIT_LABEL, type AuditArea, type AuditList } from '../../shared/domain.ts';
import { api, formatDateTime, useAction, useGet } from '../lib.ts';
import { Alert, Loading } from '../ui.tsx';

export function Audit() {
  const [area, setArea] = useState<AuditArea | ''>('');
  const { data, error, reload, setData } = useGet<AuditList>(`/admin/audit?area=${area}`);
  const more = useAction();
  return (
    <section className="card stack"><h2>Registro de mudanças</h2>
      <p className="muted">Quem mudou preços, percentuais, estoque, acessos e ajustes, e quando. Não pode ser apagado pelo sistema.</p>
      <div className="filters" role="group" aria-label="Filtrar por assunto">{(['', ...AUDIT_AREAS] as const).map((a) => <button key={a} aria-pressed={a === area} onClick={() => setArea(a)}>{a ? AUDIT_LABEL[a] : 'Tudo'}</button>)}</div>
      {!data ? <Loading error={error} retry={reload} /> : data.entries.length ? <ol className="events">{data.entries.map((e) => <li key={e.id}><p>{e.message}</p><small>{formatDateTime(e.createdAt)}, {e.author}, {AUDIT_LABEL[e.area]}</small></li>)}</ol> : <p>Nenhuma mudança registrada ainda.</p>}
      <Alert error={more.error} />
      {data?.hasMore && <div><button className="btn" disabled={more.busy} onClick={() => more.run(async () => {
        const next = await api<AuditList>('GET', `/admin/audit?area=${area}&offset=${data.entries.length}`);
        setData({ ...next, entries: [...data.entries, ...next.entries.filter((e) => !data.entries.some((x) => x.id === e.id))] });
      })}>Carregar mais</button></div>}
    </section>
  );
}

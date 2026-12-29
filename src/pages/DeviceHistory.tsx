import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { DeviceVisit } from '../../shared/domain.ts';
import { deviceName, formatDate, today, useGet } from '../lib.ts';
import { StatusBadge, Tag } from '../ui.tsx';

/** Outras ordens do mesmo aparelho. Enquanto a pessoa digita, espera uma pausa antes de procurar. */
export function DeviceHistory({ serial, except }: { serial: string; except?: number | undefined }) {
  const [settled, setSettled] = useState(serial);
  useEffect(() => { const timer = setTimeout(() => setSettled(serial), 300); return () => clearTimeout(timer); }, [serial]);
  const { data } = useGet<DeviceVisit[]>(`/devices?serial=${encodeURIComponent(settled.trim())}`);
  const visits = data?.filter((v) => v.id !== except) ?? [];
  if (!visits.length) return null;
  const covered = visits.find((v) => v.warrantyUntil && v.warrantyUntil >= today());
  return (
    <section className="card stack visits" role="status">
      <h2>Este aparelho já passou pela loja</h2>
      {covered && except === undefined && <p className="note">A garantia da ordem <Link to={`/ordens/${covered.id}`} target="_blank">{String(covered.id).padStart(4, '0')}</Link> vale até {formatDate(covered.warrantyUntil!)}. Se for o mesmo defeito, abra aquela ordem e use Acionar garantia.</p>}
      <ul className="team">{visits.map((v) => (
        <li key={v.id}><Link className="plain" to={`/ordens/${v.id}`} target={except === undefined ? '_blank' : undefined}><Tag id={v.id} /></Link>
          <div><strong>{v.reportedIssue}</strong><small>{deviceName(v)}, {v.customerName}, {formatDate(v.createdAt)}</small>
            {v.warrantyUntil && <small>{v.warrantyUntil >= today() ? 'Garantia até' : 'Garantia venceu em'} {formatDate(v.warrantyUntil)}</small>}</div><StatusBadge status={v.status} /></li>
      ))}</ul>
    </section>
  );
}

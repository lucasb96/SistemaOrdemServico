import { Camera, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useLocation } from 'react-router';
import { MAX_PHOTOS, type OrderDetail, type Photo, type PhotoStage, STAGE_LABEL } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, compressPhoto, formatDateTime, uploadPhotos, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

export function PhotoPicker({ label, disabled, onPick }: { label: string; disabled?: boolean; onPick: (files: File[]) => void }) {
  const id = useId();
  return (
    <div className="picker">
      <input id={id} className="sr-only" type="file" accept="image/*" multiple disabled={disabled}
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onPick(files); }} />
      <label htmlFor={id} className="btn"><Camera aria-hidden />{label}</label>
    </div>
  );
}

export function PhotoGrid({ photos, stage, base, onRemove }: { photos: Photo[]; stage: PhotoStage; base: string; onRemove?: ((id: number) => void) | undefined }) {
  return (
    <ul className="photos">{photos.map((p, i) => (
      <li key={p.id}>
        <a href={`/api${base}/${p.id}`} target="_blank" rel="noreferrer"><img src={`/api${base}/${p.id}`} loading="lazy" alt={`${STAGE_LABEL[stage]}, foto ${i + 1}`} /></a>
        <small>{formatDateTime(p.createdAt)}</small>
        {onRemove && <button type="button" className="icon-btn" aria-label={`Excluir foto ${i + 1} da ${STAGE_LABEL[stage].toLowerCase()}`} onClick={() => onRemove(p.id)}><Trash2 aria-hidden /></button>}
      </li>
    ))}</ul>
  );
}

export function OrderPhotos({ order, onChange }: { order: OrderDetail; onChange: (order: OrderDetail) => void }) {
  const { user } = useSession();
  const { busy, error, run } = useAction();
  const failed = (useLocation().state as { photoError?: string } | null)?.photoError;
  const closed = order.status === 'delivered' || order.status === 'canceled';
  const base = `/orders/${order.id}/photos`;
  return (
    <section className="card stack">
      <div><h2>Fotos do aparelho</h2><p className="muted">O cliente também vê estas fotos no link de acompanhamento.</p></div>
      {failed && !error && <p className="alert" role="alert">A ordem foi aberta, mas nem todas as fotos foram enviadas: {failed}</p>}
      <div className="stages">{(['in', 'out'] as const).map((stage) => {
        const photos = order.photos.filter((p) => p.stage === stage);
        return (
          <div key={stage} className="stack">
            <h3>{STAGE_LABEL[stage]}</h3>
            {photos.length ? <PhotoGrid photos={photos} stage={stage} base={base} onRemove={!busy && (!closed || user.role === 'admin') ? (photoId) => {
              if (confirm('Excluir esta foto? A exclusão fica registrada no histórico.')) void run(async () => onChange(await api('DELETE', `${base}/${photoId}`)));
            } : undefined} /> : <p className="muted">Nenhuma foto.</p>}
            {!(stage === 'in' && closed) && photos.length < MAX_PHOTOS && <PhotoPicker label="Adicionar fotos" disabled={busy} onPick={(files) => run(async () => {
              // Mostra também as que deram certo caso uma falhe no meio.
              try { await uploadPhotos(order.id, stage, files); } finally { onChange(await api('GET', `/orders/${order.id}`)); }
            })} />}
          </div>
        );
      })}</div>
      {busy && <p className="muted" role="status">Processando…</p>}
      <Alert error={error} />
    </section>
  );
}

/** Fotos escolhidas antes de a ordem existir. */
export function PendingPhotos({ photos, onChange }: { photos: Blob[]; onChange: (photos: Blob[]) => void }) {
  const { busy, error, run } = useAction();
  return (
    <section className="card stack">
      <div><h2>Fotos da entrada</h2><p className="muted">Registre riscos e trincas antes de abrir o aparelho. O cliente também vê as fotos.</p></div>
      {photos.length > 0 && <ul className="photos">{photos.map((blob, i) => (
        <li key={i}><Preview blob={blob} alt={`Foto ${i + 1}`} />
          <button type="button" className="icon-btn" aria-label={`Remover foto ${i + 1}`} onClick={() => onChange(photos.filter((x) => x !== blob))}><Trash2 aria-hidden /></button></li>
      ))}</ul>}
      {photos.length < MAX_PHOTOS && <PhotoPicker label="Adicionar fotos" disabled={busy} onPick={(files) => run(async () => {
        const ready: Blob[] = [];
        for (const file of files.slice(0, MAX_PHOTOS - photos.length)) ready.push(await compressPhoto(file));
        onChange([...photos, ...ready]);
      })} />}
      <Alert error={error} />
    </section>
  );
}
function Preview({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [blob]);
  return <img src={url} alt={alt} />;
}

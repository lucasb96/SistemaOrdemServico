import { type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useId } from 'react';
import { STATUS_LABEL, type Status } from '../shared/domain.ts';
import { type ApiError, osNumber } from './lib.ts';

type FieldProps = { label: string; name: string; error?: ApiError | null; errorKey?: string; hint?: string };

function FieldShell({ id, label, hint, message, children }: { id: string; label: string; hint?: string | undefined; message?: string | undefined; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {(message || hint) && <small id={`${id}-help`} className={message ? 'field-error' : undefined}>{message ?? hint}</small>}
    </div>
  );
}
export function Field({ label, error, errorKey, hint, ...props }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const message = error?.fields[errorKey ?? props.name];
  return (
    <FieldShell {...{ id, label, hint, message }}>
      <input id={id} aria-invalid={!!message} aria-describedby={message || hint ? `${id}-help` : undefined} {...props} />
    </FieldShell>
  );
}
export function Area({ label, error, errorKey, hint, ...props }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const message = error?.fields[errorKey ?? props.name];
  return (
    <FieldShell {...{ id, label, hint, message }}>
      <textarea id={id} rows={3} aria-invalid={!!message} aria-describedby={message || hint ? `${id}-help` : undefined} {...props} />
    </FieldShell>
  );
}

export const Alert = ({ error }: { error?: ApiError | null | undefined }) =>
  error ? <p className="alert" role="alert">{error.message}</p> : null;

export const StatusBadge = ({ status }: { status: Status }) => <span className={`status s-${status}`}>{STATUS_LABEL[status]}</span>;

/** Etiqueta com furo, como a que vai presa ao aparelho. */
export const Tag = ({ id, large }: { id: number; large?: boolean }) => (
  <span className={large ? 'tag tag-large' : 'tag'}><span className="sr-only">Ordem </span>{osNumber(id)}</span>
);

export function Loading({ error, retry }: { error?: ApiError | undefined; retry?: () => void }) {
  if (!error) return <p className="muted pad" role="status">Carregando…</p>;
  return <div className="empty"><p role="alert">{error.message}</p>{retry && <button className="btn" onClick={retry}>Tentar de novo</button>}</div>;
}

import { Check, CheckCircle2, MessageCircle } from 'lucide-react';
import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useEffect, useId, useState } from 'react';
import { logoUrl, METHOD_LABEL, METHODS, type OrderDetail, type Shop, STATUS_LABEL, type Status } from '../shared/domain.ts';
import type { MessageKind } from '../shared/messages.ts';
import { useSession } from './App.tsx';
import { api, type ApiError, kindOf, orderMessage, osNumber, whatsappUrl } from './lib.ts';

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

/** Avisos de que deu certo. Somem sozinhos; erros continuam ao lado do que falhou. */
export function Toaster() {
  const [message, setMessage] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      clearTimeout(timer);
      setMessage({ id: Date.now(), text: (e as CustomEvent<string>).detail });
      timer = setTimeout(() => setMessage(null), 4000);
    };
    window.addEventListener('toast', show);
    return () => { clearTimeout(timer); window.removeEventListener('toast', show); };
  }, []);
  return <div className="toaster no-print" role="status">{message && <p key={message.id} className="toast"><CheckCircle2 aria-hidden />{message.text}</p>}</div>;
}

export const PageHead = ({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) => (
  <div className="page-head"><div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>{children && <div className="actions">{children}</div>}</div>
);
/** Topo dos impressos: logo e dados da loja, com o nome do documento ao lado. */
export function Letterhead({ children }: { children: ReactNode }) {
  const { shop } = useSession();
  return <header className="split"><div className="letterhead">{shop.logo && <img className="logo" src={logoUrl(shop)} alt="" />}<div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div></div>{children}</header>;
}
export const Empty = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => <div className="empty"><span className="empty-icon" aria-hidden>{icon}</span>{children}</div>;
export const MethodSelect = ({ id, ...props }: { id: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'>) => (
  <select id={id} {...props}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
);

const STEPS = ['Recebido', 'Em análise', 'Orçamento', 'Conserto', 'Pronto', 'Entregue'];
const STEP_OF: Record<Status, number> = { received: 0, diagnosing: 1, awaiting_approval: 2, approved: 2, rejected: 2, waiting_part: 3, repairing: 3, ready: 4, delivered: 5, canceled: -1 };
/** Caminho da ordem, igual para a equipe e para o cliente. */
export function Steps({ status }: { status: Status }) {
  const step = STEP_OF[status];
  if (step < 0) return null;
  return <ol className="steps">{STEPS.map((label, i) => (
    <li key={label} className={i < step || step === 5 ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
      <span aria-hidden>{(i < step || step === 5) && <Check />}</span>{label}</li>
  ))}</ol>;
}

interface Contact { shop: Shop; order: Parameters<typeof orderMessage>[1] & { customerPhone: string }; kind?: MessageKind; cents?: number; days?: number; label: string; name?: string; primary?: boolean; onSent?: (order: OrderDetail) => void }
/** Abre a conversa com a mensagem pronta e anota no histórico da ordem que ela foi aberta. */
export const WhatsApp = ({ shop, order, kind = kindOf(order), cents, days, label, name, primary, onSent }: Contact) => (
  <a className={primary ? 'btn primary' : 'btn'} target="_blank" rel="noreferrer" aria-label={name} href={whatsappUrl(order.customerPhone, orderMessage(shop, order, kind, cents, days))}
    onClick={() => void api<OrderDetail>('POST', `/orders/${order.id}/notices`, { kind }).then(onSent, () => undefined)}><MessageCircle aria-hidden />{label}</a>
);

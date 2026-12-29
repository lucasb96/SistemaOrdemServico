import { useState } from 'react';
import type { User } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, type ApiError, formValues, percentToInput, readPercent, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading } from '../ui.tsx';

const Role = ({ value = 'technician', id }: { value?: User['role']; id: string }) => (
  <div className="field"><label htmlFor={id}>Acesso</label>
    <select id={id} name="role" defaultValue={value}><option value="technician">Técnico: ordens e clientes</option><option value="admin">Administrador: acesso total</option></select></div>
);

const Commission = ({ bps = 0, error }: { bps?: number; error: ApiError | null }) => (
  <Field label="Comissão em %" name="commissionBps" inputMode="decimal" defaultValue={percentToInput(bps)} hint="Sobre as ordens entregues. Vale para as próximas entregas" error={error} />
);
const readUser = (form: HTMLFormElement) => { const values = formValues(form); return { ...values, commissionBps: readPercent(values, 'commissionBps') }; };

export function Team() {
  const { user } = useSession();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const { data, error, reload } = useGet<User[]>(user.role === 'admin' ? '/admin/users' : '/session');
  if (user.role !== 'admin') return <div className="empty"><p>Só administradores podem ver os funcionários.</p></div>;
  return (
    <>
      <div className="page-head"><h1>Funcionários</h1>{!adding && <button className="btn primary" onClick={() => setAdding(true)}>Cadastrar funcionário</button>}</div>
      {adding && <AddForm onClose={() => setAdding(false)} onSaved={async () => { await reload(); setAdding(false); }} />}
      {!data ? <Loading error={error} retry={reload} /> : <ul className="card team">{data.map((u) => (
        <li key={u.id}>{editing === u.id ? <EditForm target={u} onClose={() => setEditing(null)} onSaved={reload} /> : <>
          <div><strong>{u.name}{u.id === user.id && ' (você)'}</strong><small>{u.email}{u.commissionBps > 0 && `, comissão de ${percentToInput(u.commissionBps)}%`}</small></div>
          <span className={u.active ? 'status' : 'status s-canceled'}>{!u.active ? 'Sem acesso' : u.role === 'admin' ? 'Administrador' : 'Técnico'}</span>
          <button className="btn" onClick={() => setEditing(u.id)} aria-label={`Editar ${u.name}`}>Editar</button></>}</li>
      ))}</ul>}
    </>
  );
}

function AddForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; void run(async () => { await api('POST', '/admin/users', readUser(form)); await onSaved(); }); }}>
      <h2>Novo funcionário</h2>
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} autoComplete="off" error={error} />
        <Field label="E-mail" name="email" type="email" required autoComplete="off" hint="Usado para entrar no sistema" error={error} />
        <Field label="Senha inicial" name="password" type="password" required minLength={8} autoComplete="new-password" hint="A pessoa pode trocar em Ajustes" error={error} />
        <Role id="new-role" />
        <Commission error={error} />
      </div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Cadastrar</button><button type="button" className="btn" onClick={onClose}>Descartar</button></div>
    </form>
  );
}

function EditForm({ target, onClose, onSaved }: { target: User; onClose: () => void; onSaved: () => Promise<void> }) {
  const { user, reload: reloadSession } = useSession();
  const self = target.id === user.id;
  const { busy, error, run } = useAction();
  const reset = useAction();
  const [resetDone, setResetDone] = useState(false);
  const save = (read: () => Partial<User>) => run(async () => {
    const patch = read();
    await api('PUT', `/admin/users/${target.id}`, { name: target.name, email: target.email, role: target.role, active: target.active, ...patch });
    await onSaved();
    if (self) await reloadSession();
    onClose();
  });
  return (
    <div className="stack edit">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; void save(() => readUser(form)); }}>
        <div className="grid">
          <Field label="Nome" name="name" required maxLength={120} defaultValue={target.name} error={error} />
          <Field label="E-mail" name="email" type="email" required defaultValue={target.email} error={error} />
          {!self && <Role id="edit-role" value={target.role} />}
          <Commission bps={target.commissionBps} error={error} />
        </div>
        <Alert error={error} />
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Fechar</button>
          {!self && <button type="button" className={target.active ? 'btn danger' : 'btn'} disabled={busy} onClick={() => save(() => ({ active: !target.active }))}>{target.active ? 'Tirar acesso' : 'Devolver acesso'}</button>}</div>
      </form>
      {self ? <p className="muted">Para trocar a sua senha, use Ajustes.</p> : (
        <form className="actions" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = formValues(form);
          setResetDone(false);
          void reset.run(async () => { await api('PUT', `/admin/users/${target.id}/password`, values); form.reset(); setResetDone(true); });
        }}>
          <Field label="Definir nova senha" name="password" type="password" required minLength={8} autoComplete="new-password" error={reset.error} />
          <button className="btn end" disabled={reset.busy}>Redefinir</button>
          <span className="muted" role="status">{resetDone && 'Senha redefinida. A pessoa precisa entrar de novo.'}</span>
        </form>
      )}
    </div>
  );
}

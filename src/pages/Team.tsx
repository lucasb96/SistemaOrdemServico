import { HandCoins, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DEFAULT_PERMISSIONS, type Permission, PERMISSION_LABEL, PERMISSIONS, type Role, ROLE_LABEL, ROLES, type User } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, type ApiError, formValues, percentToInput, readPercent, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading, PageHead } from '../ui.tsx';

const ROLE_HINT: Record<Role, string> = {
  admin: 'Pode tudo, inclusive relatórios, ajustes e funcionários.', technician: 'Atende, conserta e pode ser o responsável por ordens.', attendant: 'Atende e vende, mas não aparece como responsável por consertos.',
};
/** Tipo de acesso e o que a pessoa pode além do atendimento. Trocar o tipo sugere as permissões dele. */
function Access({ role: initial = 'technician', permissions = DEFAULT_PERMISSIONS[initial], maxDiscountBps = 10_000, id, error }: { role?: Role; permissions?: readonly Permission[]; maxDiscountBps?: number; id: string; error: ApiError | null }) {
  const [role, setRole] = useState(initial);
  const [allowed, setAllowed] = useState(permissions);
  return (
    <>
      <div className="half field"><label htmlFor={id}>Acesso</label>
        <select id={id} name="role" value={role} onChange={(e) => { const next = e.target.value as Role; setRole(next); setAllowed(next === initial ? permissions : DEFAULT_PERMISSIONS[next]); }}>{ROLES.toReversed().map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select><small>{ROLE_HINT[role]}</small></div>
      {role !== 'admin' && <fieldset><legend>Também pode</legend>{PERMISSIONS.map((p) => <label key={p} className="check"><input type="checkbox" name={`can-${p}`} checked={allowed.includes(p)} onChange={(e) => setAllowed(e.target.checked ? [...allowed, p] : allowed.filter((x) => x !== p))} />{PERMISSION_LABEL[p]}</label>)}</fieldset>}
      {role !== 'admin' && allowed.includes('discount') && <div className="half"><Field label="Desconto máximo em %" name="maxDiscountBps" inputMode="decimal" defaultValue={percentToInput(maxDiscountBps)} hint="Vale para cada ordem e cada venda. Use 100 para não limitar" error={error} /></div>}
    </>
  );
}

const Commission = ({ bps = 0, error }: { bps?: number; error: ApiError | null }) => (
  <Field label="Comissão em %" name="commissionBps" inputMode="decimal" defaultValue={percentToInput(bps)} hint="Sobre as ordens entregues. Vale para as próximas entregas" error={error} />
);
const readUser = (form: HTMLFormElement) => { const values = formValues(form); return { name: values.name, email: values.email, password: values.password, ...(values.role && { role: values.role as Role, permissions: PERMISSIONS.filter((p) => values[`can-${p}`] === 'on') }), commissionBps: readPercent(values, 'commissionBps'), ...(values.maxDiscountBps !== undefined && { maxDiscountBps: readPercent(values, 'maxDiscountBps') }) }; };

export function Team() {
  const { user } = useSession();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const { data, error, reload } = useGet<User[]>(user.role === 'admin' ? '/admin/users' : '/session');
  if (user.role !== 'admin') return <div className="empty"><p>Só administradores podem ver os funcionários.</p></div>;
  return (
    <>
      <PageHead title="Funcionários" subtitle="Quem entra no sistema e a comissão de cada um."><Link className="btn" to="/comissoes"><HandCoins aria-hidden />Pagar comissões</Link>{!adding && <button className="btn primary" onClick={() => setAdding(true)}><Plus aria-hidden />Cadastrar funcionário</button>}</PageHead>
      {adding && <AddForm onClose={() => setAdding(false)} onSaved={async () => { await reload(); setAdding(false); }} />}
      {!data ? <Loading error={error} retry={reload} /> : <ul className="card team">{data.map((u) => (
        <li key={u.id}>{editing === u.id ? <EditForm target={u} onClose={() => setEditing(null)} onSaved={reload} /> : <>
          <div><strong>{u.name}{u.id === user.id && ' (você)'}</strong><small>{u.email}{u.commissionBps > 0 && `, comissão de ${percentToInput(u.commissionBps)}%`}{u.role !== 'admin' && u.permissions.includes('discount') && u.maxDiscountBps < 10_000 && `, desconto de até ${percentToInput(u.maxDiscountBps)}%`}</small></div>
          <span className={u.active ? 'status' : 'status s-canceled'}>{!u.active ? 'Sem acesso' : ROLE_LABEL[u.role]}</span>
          <button className="btn" onClick={() => setEditing(u.id)} aria-label={`Editar ${u.name}`}>Editar</button></>}</li>
      ))}</ul>}
    </>
  );
}

function AddForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; void run(async () => { await api('POST', '/admin/users', readUser(form)); await onSaved(); }, 'Funcionário cadastrado'); }}>
      <h2>Novo funcionário</h2>
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} autoComplete="off" error={error} />
        <Field label="E-mail" name="email" type="email" required autoComplete="off" hint="Usado para entrar no sistema" error={error} />
        <Field label="Senha inicial" name="password" type="password" required minLength={8} autoComplete="new-password" hint="A pessoa pode trocar em Ajustes" error={error} />
        <Commission error={error} />
      </div>
      <Access id="new-role" error={error} />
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
  const save = (read: () => object) => run(async () => {
    const patch = read();
    await api('PUT', `/admin/users/${target.id}`, { name: target.name, email: target.email, role: target.role, active: target.active, ...patch });
    await onSaved();
    if (self) await reloadSession();
    onClose();
  }, 'Alterações salvas');
  return (
    <div className="stack edit">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; void save(() => readUser(form)); }}>
        <div className="grid">
          <Field label="Nome" name="name" required maxLength={120} defaultValue={target.name} error={error} />
          <Field label="E-mail" name="email" type="email" required defaultValue={target.email} error={error} />
          <Commission bps={target.commissionBps} error={error} />
        </div>
        {!self && <Access id="edit-role" role={target.role} permissions={target.permissions} maxDiscountBps={target.maxDiscountBps} error={error} />}
        <Alert error={error} />
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Fechar</button>
          {!self && <button type="button" className={target.active ? 'btn danger' : 'btn'} disabled={busy} onClick={() => save(() => ({ active: !target.active }))}>{target.active ? 'Tirar acesso' : 'Devolver acesso'}</button>}</div>
      </form>
      {self ? <p className="muted">Para trocar a sua senha, use Ajustes.</p> : (
        <form className="actions" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = formValues(form);
          void reset.run(async () => { await api('PUT', `/admin/users/${target.id}/password`, values); form.reset(); }, 'Senha redefinida. A pessoa precisa entrar de novo');
        }}>
          <Field label="Definir nova senha" name="password" type="password" required minLength={8} autoComplete="new-password" error={reset.error} />
          <button className="btn end" disabled={reset.busy}>Redefinir</button>
        </form>
      )}
    </div>
  );
}

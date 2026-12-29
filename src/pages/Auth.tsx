import { api, formValues, useAction } from '../lib.ts';
import { Alert, Field } from '../ui.tsx';

export function Auth({ setup, shopName, onDone }: { setup: boolean; shopName: string; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <main className="auth">
      <form className="card stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void run(async () => { await api('POST', setup ? '/setup' : '/login', values); await onDone(); });
      }}>
        <div>
          <h1>{setup ? 'Configure sua assistência' : shopName}</h1>
          <p className="muted">{setup ? 'Crie o acesso de administrador para começar.' : 'Entre para ver as ordens de serviço.'}</p>
        </div>
        {setup && <Field label="Nome da loja" name="shopName" required maxLength={120} error={error} />}
        {setup && <Field label="Seu nome" name="name" required maxLength={120} autoComplete="name" error={error} />}
        <Field label="E-mail" name="email" type="email" required autoComplete="username" error={error} />
        <Field label="Senha" name="password" type="password" required minLength={setup ? 8 : undefined}
          autoComplete={setup ? 'new-password' : 'current-password'} hint={setup ? 'Pelo menos 8 caracteres.' : undefined} error={error} />
        <Alert error={error} />
        <button className="btn primary" disabled={busy}>{setup ? 'Criar acesso' : 'Entrar'}</button>
      </form>
    </main>
  );
}

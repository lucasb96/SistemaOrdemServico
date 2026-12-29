import { useState } from 'react';
import { api, formValues, useAction } from '../lib.ts';
import { Alert, Field } from '../ui.tsx';

type Mode = 'setup' | 'login' | 'recover';
const TEXT: Record<Mode, { path: string; intro: string; button: string }> = {
  setup: { path: '/setup', intro: 'Crie o acesso de administrador para começar.', button: 'Criar acesso' },
  login: { path: '/login', intro: 'Entre para ver as ordens de serviço.', button: 'Entrar' },
  recover: { path: '/recover', intro: 'Administradores entram com o código de recuperação gerado em Ajustes. Técnicos pedem uma senha nova a um administrador.', button: 'Trocar senha e entrar' },
};

export function Auth({ setup, shopName, onDone }: { setup: boolean; shopName: string; onDone: () => Promise<void> }) {
  const [recovering, setRecovering] = useState(false);
  const mode: Mode = setup ? 'setup' : recovering ? 'recover' : 'login';
  return <main className="auth"><AuthForm key={mode} mode={mode} shopName={shopName} onDone={onDone} onSwitch={() => setRecovering(!recovering)} /></main>;
}

function AuthForm({ mode, shopName, onDone, onSwitch }: { mode: Mode; shopName: string; onDone: () => Promise<void>; onSwitch: () => void }) {
  const { busy, error, run } = useAction();
  const { path, intro, button } = TEXT[mode];
  const creating = mode !== 'login';
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => { await api('POST', path, values); await onDone(); });
    }}>
      <div>
        <h1>{mode === 'setup' ? 'Configure sua assistência' : mode === 'recover' ? 'Esqueci a senha' : shopName}</h1>
        <p className="muted">{intro}</p>
      </div>
      {mode === 'setup' && <Field label="Nome da loja" name="shopName" required maxLength={120} error={error} />}
      {mode === 'setup' && <Field label="Seu nome" name="name" required maxLength={120} autoComplete="name" error={error} />}
      <Field label="E-mail" name="email" type="email" required autoComplete="username" error={error} />
      {mode === 'recover' && <Field label="Código de recuperação" name="code" required maxLength={60} autoComplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" error={error} />}
      <Field label={mode === 'recover' ? 'Nova senha' : 'Senha'} name="password" type="password" required minLength={creating ? 8 : undefined}
        autoComplete={creating ? 'new-password' : 'current-password'} hint={creating ? 'Pelo menos 8 caracteres.' : undefined} error={error} />
      <Alert error={error} />
      <button className="btn primary" disabled={busy}>{button}</button>
      {mode !== 'setup' && <button type="button" className="btn" onClick={onSwitch}>{mode === 'recover' ? 'Voltar' : 'Esqueci a senha'}</button>}
    </form>
  );
}

import { Printer } from 'lucide-react';
import { useState } from 'react';
import { useSession } from '../App.tsx';
import { api, formatDate, formValues, today, useAction } from '../lib.ts';
import { Alert, Field } from '../ui.tsx';

/** O código aparece uma vez só: o sistema guarda apenas uma marca dele, que não permite lê-lo de novo. */
export function Recovery() {
  const { shop, user, needsRecovery, reload } = useSession();
  const { busy, error, run } = useAction();
  const [code, setCode] = useState('');
  if (code) return (
    <section className="card stack print-alone">
      <h2>Código de recuperação</h2>
      <p>{shop.name}, acesso de {user.name} ({user.email}). Gerado em {formatDate(today())}.</p>
      <p className="secret">{code}</p>
      <p>Se esquecer a senha, clique em Esqueci a senha na tela de entrada e use este código. Ele vale uma vez. Quem tiver este papel consegue entrar como administrador, então guarde em lugar seguro, fora do balcão.</p>
      <p className="note no-print">Imprima ou anote agora. O código não aparece de novo.</p>
      <div className="actions no-print"><button className="btn primary" onClick={() => window.print()}><Printer aria-hidden />Imprimir</button><button className="btn" onClick={() => setCode('')}>Já guardei</button></div>
    </section>
  );
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => { setCode((await api<{ code: string }>('POST', '/admin/recovery-code', values)).code); await reload(); });
    }}>
      <h2>Código de recuperação</h2>
      <p>{needsRecovery ? 'Você ainda não tem um código. Sem ele, esquecer a senha pode deixar a loja sem acesso de administrador.' : 'Você já tem um código guardado. Se o perdeu, gere outro: o anterior deixa de valer.'}</p>
      <div className="half"><Field label="Sua senha atual" name="current" type="password" required autoComplete="current-password" error={error} /></div>
      <Alert error={error} />
      <div><button className={needsRecovery ? 'btn primary' : 'btn'} disabled={busy}>{needsRecovery ? 'Gerar código' : 'Gerar outro código'}</button></div>
    </form>
  );
}

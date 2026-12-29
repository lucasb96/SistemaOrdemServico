import { ScanBarcode } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import type { Part } from '../../shared/domain.ts';

export const findByCode = (parts: Part[], code: string) => parts.filter((p) => p.active && p.sku && p.sku.toLowerCase() === code.trim().toLowerCase());

/** O leitor funciona como um teclado: digita o código e tecla Enter. `onFound` devolve o motivo quando a peça não pode entrar. */
export function CodeField({ parts, onFound, notFound }: { parts: Part[] | undefined; onFound: (part: Part) => string | void; notFound?: (code: string) => ReactNode }) {
  const id = useId();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<ReactNode>(null);
  const read = () => {
    if (!code.trim()) return;
    if (!parts) { setProblem('O estoque ainda está carregando. Leia de novo.'); return; }
    const found = findByCode(parts, code);
    if (found.length === 1) setProblem(onFound(found[0]!) ?? null);
    else setProblem(found.length ? `Há mais de uma peça com o código ${code.trim()}. Corrija em Estoque.` : <>Nenhuma peça com o código {code.trim()}. {notFound?.(code.trim())}</>);
    setCode('');
  };
  return (
    <div className="field">
      <label htmlFor={id}>Código de barras</label>
      <div className="search"><ScanBarcode aria-hidden /><input id={id} value={code} autoFocus autoComplete="off" maxLength={60} aria-describedby={`${id}-help`} onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); read(); } }} /></div>
      <small id={`${id}-help`} role="status" className={problem ? 'field-error' : undefined}>{problem ?? 'Passe o leitor, ou digite o código e tecle Enter'}</small>
    </div>
  );
}

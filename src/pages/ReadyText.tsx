import type { TextKind } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';

/** Põe um texto pronto no campo `name` do mesmo formulário, depois do que já foi escrito. */
export function ReadyText({ kind, name, label }: { kind: TextKind; name: string; label: string }) {
  const { shop } = useSession();
  const texts = shop.readyTexts[kind];
  if (!texts.length) return null;
  return <select className="ready-text" aria-label={`Texto pronto para ${label}`} value="" onChange={(e) => {
    const field = e.currentTarget.form?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
    const text = texts[Number(e.target.value)];
    if (!field || text === undefined) return;
    const before = field.value.trim();
    const joined = before ? `${before}${field.tagName === 'TEXTAREA' && /[.!?]$/.test(before) ? ' ' : ', '}${text}` : text;
    if (field.maxLength > 0 && joined.length > field.maxLength) return;
    field.value = joined;
    field.focus();
  }}><option value="">Texto pronto…</option>{texts.map((t, i) => <option key={i} value={i}>{t.length > 80 ? `${t.slice(0, 80)}…` : t}</option>)}</select>;
}

import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { money, type Part } from '../../shared/domain.ts';
import { api, toast, useAction, useGet } from '../lib.ts';
import { Alert, Loading, PageHead } from '../ui.tsx';
import { CodeField } from './Scan.tsx';

/** `expected` é o que o sistema tinha quando a peça começou a ser contada. */
interface Row { partId: number; expected: number; counted: string }
const KEY = 'contagem';
const stored = (): Row[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[]; } catch { return []; } };
const valid = (r: Row) => /^\d{1,5}$/.test(r.counted);

export function Count() {
  const { data, error: loadError, reload } = useGet<Part[]>('/parts');
  const { busy, error, run } = useAction();
  // Contar leva tempo: o que já foi contado fica guardado neste computador.
  const [rows, setRows] = useState(stored);
  useEffect(() => { try { rows.length ? localStorage.setItem(KEY, JSON.stringify(rows)) : localStorage.removeItem(KEY); } catch { /* segue sem guardar */ } }, [rows]);
  if (!data) return <Loading error={loadError} retry={reload} />;
  const partOf = (id: number) => data.find((p) => p.id === id);
  const list = rows.filter((r) => partOf(r.partId));
  const add = (part: Part, counted: (before: string) => string) => setRows((all) => {
    const row = all.find((r) => r.partId === part.id) ?? { partId: part.id, expected: part.quantity, counted: '' };
    return [{ ...row, counted: counted(row.counted) }, ...all.filter((r) => r.partId !== part.id)];
  });
  const left = data.filter((p) => p.active && !list.some((r) => r.partId === p.id));
  const differences = list.filter((r) => valid(r) && Number(r.counted) !== r.expected);
  const value = differences.reduce((n, r) => n + (Number(r.counted) - r.expected) * partOf(r.partId)!.costCents, 0);
  const moved = list.filter((r) => partOf(r.partId)!.quantity !== r.expected);
  return (
    <>
      <PageHead title="Contagem de estoque" subtitle="Leia ou digite o que há na prateleira. O estoque só muda quando você confirmar."><Link className="btn" to="/estoque">Voltar às peças</Link></PageHead>
      <section className="card stack"><div className="grid"><CodeField parts={data} onFound={(p) => add(p, (n) => String((Number(n) || 0) + 1))} />
        <div className="field"><label htmlFor="count-part">Ou escolha a peça</label><select id="count-part" value="" onChange={(e) => { const part = partOf(Number(e.target.value)); if (part) add(part, (n) => n); }}>
          <option value="">Peça…</option>{left.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><small>{left.length ? `Faltam ${left.length} ${left.length === 1 ? 'peça' : 'peças'}` : 'Todas as peças já estão na lista'}</small></div></div></section>
      {moved.length > 0 && <div className="note split"><p>{moved.map((r) => partOf(r.partId)!.name).join(', ')}: houve venda ou entrada depois do início da contagem. Conte de novo.</p>
        <button className="btn" onClick={() => setRows((all) => all.map((r) => (moved.includes(r) ? { ...r, expected: partOf(r.partId)!.quantity, counted: '' } : r)))}>Recontar</button></div>}
      {list.length > 0 && <form className="card stack" onSubmit={(e) => {
        e.preventDefault();
        if (differences.length && !confirm(`Ajustar ${differences.length === 1 ? '1 peça' : `${differences.length} peças`} no estoque?`)) return;
        void run(async () => {
          try {
            const { adjusted } = await api<{ adjusted: number }>('POST', '/parts/count', { items: list.map((r) => ({ partId: r.partId, expected: r.expected, counted: Number(r.counted) })) });
            setRows([]);
            toast(adjusted ? `Contagem concluída: ${adjusted === 1 ? '1 peça ajustada' : `${adjusted} peças ajustadas`}` : 'Contagem concluída, sem diferenças');
          } finally { await reload(); }
        });
      }}>
        <ul className="team">{list.map((r) => {
          const part = partOf(r.partId)!;
          const difference = Number(r.counted) - r.expected;
          return <li key={r.partId}><div><strong>{part.name}</strong><small>No sistema: {r.expected}</small></div>
            {valid(r) && <span className={difference > 0 ? 'diff-up' : difference < 0 ? 'diff-down' : 'muted'}>{difference === 0 ? 'Confere' : difference > 0 ? `Sobram ${difference}` : `Faltam ${-difference}`}</span>}
            <input className="short" aria-label={`Contado de ${part.name}`} inputMode="numeric" value={r.counted} onChange={(e) => setRows((all) => all.map((x) => (x.partId === r.partId ? { ...x, counted: e.target.value.trim() } : x)))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
            <button type="button" className="icon-btn" aria-label={`Tirar ${part.name} da contagem`} onClick={() => setRows((all) => all.filter((x) => x.partId !== r.partId))}><Trash2 aria-hidden /></button></li>;
        })}</ul>
        <div className="split"><p>{differences.length ? `${differences.length === 1 ? '1 diferença' : `${differences.length} diferenças`}, ${money(Math.abs(value))} a ${value < 0 ? 'menos' : 'mais'} pelo custo` : 'Nenhuma diferença até aqui'}. Peças fora da lista não mudam.</p>
          <div className="actions"><button type="button" className="btn quiet danger" onClick={() => { if (confirm('Descartar esta contagem?')) setRows([]); }}>Descartar</button><button className="btn primary" disabled={busy || moved.length > 0 || !list.every(valid)}>{differences.length ? 'Ajustar o estoque' : 'Concluir contagem'}</button></div></div>
        <Alert error={error} />
      </form>}
    </>
  );
}

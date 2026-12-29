import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { customerRows, type Columns, guessColumns, IMPORT_FIELDS, type ImportKind, type ImportResult, MAX_IMPORT_ROWS, partRows } from '../../shared/importer.ts';
import { readSheet } from '../../shared/sheet.ts';
import type { ImportEntry } from '../../shared/domain.ts';
import { api, ApiError, formatDateTime, useAction, useGet } from '../lib.ts';
import { Alert, PageHead } from '../ui.tsx';
import { AdminOnly } from './Finance.tsx';

type Line = { line: number; cells: string[] };
const TEXT = {
  customers: { title: 'Importar clientes', back: '/clientes', subtitle: 'Traz o cadastro de outro sistema ou de uma planilha do Excel.', one: 'cliente novo', many: 'clientes novos', example: 'Nome, Telefone, E-mail, CPF ou CNPJ, Observações' },
  parts: { title: 'Importar peças', back: '/estoque', subtitle: 'Traz peças e produtos de outro sistema ou de uma planilha do Excel.', one: 'peça nova', many: 'peças novas', example: 'Nome, Código, Quantidade, Custo, Preço de venda, Fornecedor' },
};

export function ImportSheet({ kind }: { kind: ImportKind }) {
  const text = TEXT[kind];
  const { busy, error, run } = useAction();
  const [sheet, setSheet] = useState<{ name: string; header: string[]; lines: Line[] } | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const past = useGet<ImportEntry[]>(`/admin/imports?kind=${kind}`);
  return (
    <AdminOnly>
      <PageHead title={text.title} subtitle={text.subtitle}><Link className="btn" to={text.back}>Voltar</Link></PageHead>
      <section className="card stack">
        <div className="actions"><div className="picker"><input id="sheet" className="sr-only" type="file" accept=".xlsx,.csv,.txt,.xls" disabled={busy} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setSheet(null); setDone(null);
          void run(async () => {
            if (file.size > 20_000_000) throw new ApiError(0, 'O arquivo é grande demais. Divida em planilhas menores.');
            let rows: Line[];
            try { rows = await readSheet(new Uint8Array(await file.arrayBuffer())); } catch (e) { throw new ApiError(0, (e as Error).message); }
            if (rows.length < 2) throw new ApiError(0, 'A planilha precisa de uma linha com os nomes das colunas e pelo menos uma linha de dados.');
            if (rows.length > MAX_IMPORT_ROWS + 1) throw new ApiError(0, `Importe até ${MAX_IMPORT_ROWS.toLocaleString('pt-BR')} linhas por vez. Esta planilha tem ${(rows.length - 1).toLocaleString('pt-BR')}.`);
            setSheet({ name: file.name, header: rows[0]!.cells, lines: rows.slice(1) });
          });
        }} /><label htmlFor="sheet" className={sheet ? 'btn' : 'btn primary'}><FileUp aria-hidden />{sheet || done ? 'Escolher outra planilha' : 'Escolher planilha'}</label></div>
          {!sheet && <p className="muted">Arquivo .xlsx ou .csv. A primeira linha precisa ter os nomes das colunas, por exemplo: {text.example}.</p>}</div>
        <Alert error={error} />
      </section>
      {done && <section className="card stack"><h2>Planilha importada</h2><p role="status">{done.created} {done.created === 1 ? text.one : text.many}{done.updated > 0 && `, ${done.updated} com preço atualizado`}.</p>
        {done.skipped.length > 0 && <Skipped result={done} />}<div><Link className="btn primary" to={text.back}>{kind === 'customers' ? 'Ver clientes' : 'Ver peças'}</Link></div></section>}
      {sheet && <Mapping key={sheet.name + sheet.lines.length} kind={kind} {...sheet} onDone={(result) => { setSheet(null); setDone(result); void past.reload(); }} />}
      {past.data && past.data.length > 0 && <Previous entries={past.data} kind={kind} onUndone={() => { setDone(null); void past.reload(); }} />}
    </AdminOnly>
  );
}

function Previous({ entries, kind, onUndone }: { entries: ImportEntry[]; kind: ImportKind; onUndone: () => void }) {
  const { busy, error, run } = useAction();
  const [result, setResult] = useState('');
  const [one, many] = kind === 'customers' ? ['cliente', 'clientes'] : ['peça', 'peças'];
  const undo = (i: ImportEntry) => run(async () => {
    const r = await api<{ removed: number; restored: number; kept: number }>('POST', `/admin/imports/${i.id}/undo`);
    setResult([`${r.removed} ${r.removed === 1 ? one : many} fora do cadastro`, r.restored > 0 && `${r.restored} com o preço de antes`, r.kept > 0 && `${r.kept} ${r.kept === 1 ? 'mantido, porque já foi usado ou alterado' : 'mantidos, porque já foram usados ou alterados'}`].filter(Boolean).join('. '));
    onUndone();
  }, 'Importação desfeita');
  return (
    <section className="card stack"><h2>Importações anteriores</h2>
      <p className="muted">Desfazer tira o que a planilha trouxe. O que já foi usado ou alterado depois fica como está.</p>
      <ul className="team">{entries.map((i) => <li key={i.id} className={i.undone ? 'voided' : undefined}><div><strong>{formatDateTime(i.createdAt)}</strong><small>{i.created} {i.created === 1 ? `${one} nov${kind === 'customers' ? 'o' : 'a'}` : `${many} nov${kind === 'customers' ? 'os' : 'as'}`}{i.updated > 0 && `, ${i.updated} com preço atualizado`}, por {i.author}{i.undone && '. Desfeita'}</small></div>
        {!i.undone && <button className="btn" disabled={busy} aria-label={`Desfazer a importação de ${formatDateTime(i.createdAt)}`} onClick={() => { if (confirm('Desfazer esta importação?')) void undo(i); }}>Desfazer</button>}</li>)}</ul>
      {result && <p role="status">{result}.</p>}<Alert error={error} />
    </section>
  );
}

function Skipped({ result }: { result: ImportResult }) {
  return <details><summary>{result.skipped.length} {result.skipped.length === 1 ? 'linha fica' : 'linhas ficam'} de fora</summary>
    <table className="lines"><thead><tr><th>Linha</th><th>Nome</th><th>Motivo</th></tr></thead><tbody>{result.skipped.slice(0, 200).map((s) => <tr key={s.line}><td>{s.line}</td><td>{s.name || '–'}</td><td>{s.reason}</td></tr>)}</tbody></table>
    {result.skipped.length > 200 && <p className="muted">Mostrando as primeiras 200.</p>}</details>;
}

function Mapping({ kind, name, header, lines, onDone }: { kind: ImportKind; name: string; header: string[]; lines: Line[]; onDone: (r: ImportResult) => void }) {
  const text = TEXT[kind];
  const { busy, error, run } = useAction();
  const [columns, setColumns] = useState<Columns>(() => guessColumns(kind, header));
  const [areaCode, setAreaCode] = useState('');
  const [update, setUpdate] = useState(false);
  const [check, setCheck] = useState<ImportResult | null>(null);
  const fields = Object.entries(IMPORT_FIELDS[kind]) as [string, { label: string; required: boolean }][];
  const missing = fields.filter(([key, f]) => f.required && (columns[key] ?? -1) < 0);
  const send = (dry: boolean) => api<ImportResult>('POST', `/admin/import/${kind}`, kind === 'customers' ? { check: dry, rows: customerRows(lines, columns, areaCode) } : { check: dry, update, rows: partRows(lines, columns) });
  const change = (set: () => void) => { set(); setCheck(null); };
  const used = fields.filter(([key]) => (columns[key] ?? -1) >= 0);
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (check) onDone(await send(false)); else setCheck(await send(true)); }); }}>
      <div><h2>Confira as colunas</h2><p className="muted">{name}, {lines.length} {lines.length === 1 ? 'linha' : 'linhas'}. Escolha de qual coluna da planilha vem cada campo.</p></div>
      <div className="grid">{fields.map(([key, f]) => (
        <div className="field" key={key}><label htmlFor={`col-${key}`}>{f.label}{f.required && ' (obrigatório)'}</label><select id={`col-${key}`} value={columns[key] ?? -1} onChange={(e) => change(() => setColumns({ ...columns, [key]: Number(e.target.value) }))}>
          <option value={-1}>Não importar</option>{header.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}</select></div>))}
        {kind === 'customers' && <div className="field"><label htmlFor="area">DDD dos telefones sem DDD</label><input id="area" inputMode="numeric" maxLength={2} placeholder="11" value={areaCode} onChange={(e) => change(() => setAreaCode(e.target.value.replace(/\D/g, '')))} /></div>}</div>
      {kind === 'parts' && <label className="check"><input type="checkbox" checked={update} onChange={(e) => change(() => setUpdate(e.target.checked))} /><span>Atualizar custo, preço e fornecedor das peças que já existem. A quantidade delas não muda.</span></label>}
      {used.length > 0 && <div className="wide"><table className="lines"><thead><tr>{used.map(([key, f]) => <th key={key}>{f.label}</th>)}</tr></thead><tbody>{lines.slice(0, 4).map((l) => <tr key={l.line}>{used.map(([key]) => <td key={key}>{l.cells[columns[key]!] || '–'}</td>)}</tr>)}</tbody></table></div>}
      {check && <div className="next"><div><p role="status"><strong>{check.created} {check.created === 1 ? text.one : text.many}</strong>{check.updated > 0 && `, ${check.updated} com preço atualizado`}{!check.skipped.length && ', nenhuma linha de fora'}.</p></div>
        <button className="btn primary" disabled={busy || !(check.created + check.updated)}>{busy ? 'Importando…' : 'Importar agora'}</button></div>}
      {check && check.skipped.length > 0 && <Skipped result={check} />}
      <Alert error={error} />
      {!check && <div className="actions"><button className="btn primary" disabled={busy || missing.length > 0}>Conferir antes de importar</button>{missing.length > 0 && <span className="muted">Escolha a coluna de {missing.map(([, f]) => f.label.toLowerCase()).join(' e de ')}.</span>}</div>}
    </form>
  );
}

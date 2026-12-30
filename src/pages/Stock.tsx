import { Boxes, ClipboardCheck, FileSpreadsheet, FileUp, Percent, Plus, ScanBarcode, Search, Tags, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { money, type Part, plain, type StockMovement } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, centsToInput, formatDateTime, formValues, osNumber, readMoney, useAction, useGet } from '../lib.ts';
import { Alert, Area, Empty, Field, Loading, PageHead } from '../ui.tsx';
import { CodeField, findByCode } from './Scan.tsx';

const isLow = (p: Part) => p.active && p.quantity <= p.minQuantity;

export function Stock() {
  const { data, error, reload } = useGet<Part[]>('/parts');
  const [term, setTerm] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [open, setOpen] = useState<number | 'new' | 'entry' | null>(null);
  const [newCode, setNewCode] = useState('');
  const { can, user } = useSession();
  // A busca geral abre direto uma peça.
  const [params, setParams] = useSearchParams();
  const wanted = Number(params.get('peca')) || null;
  useEffect(() => {
    const part = wanted && data?.find((p) => p.id === wanted);
    if (!part) return;
    setTerm(part.name); setOnlyLow(false); setOpen(part.id);
    setParams({}, { replace: true });
  }, [wanted, data, setParams]);
  const low = data?.filter(isLow).length ?? 0;
  const shown = data?.filter((p) => (!onlyLow || isLow(p)) && plain(`${p.name} ${p.sku} ${p.fits}`).includes(plain(term.trim())));
  return (
    <>
      <PageHead title="Peças e produtos">{open !== 'new' && open !== 'entry' && can('stock') && <>{user.role === 'admin' && <Link className="btn" to="/estoque/importar"><FileSpreadsheet aria-hidden />Importar planilha</Link>}<Link className="btn" to="/estoque/etiquetas"><Tags aria-hidden />Etiquetas</Link><Link className="btn" to="/estoque/contagem"><ClipboardCheck aria-hidden />Contar</Link>{can('prices') && <Link className="btn" to="/estoque/precos"><Percent aria-hidden />Reajustar preços</Link>}{can('prices') && <Link className="btn" to="/estoque/nota"><FileUp aria-hidden />Importar nota</Link>}<button className="btn" onClick={() => setOpen('entry')}><ScanBarcode aria-hidden />Dar entrada</button><button className="btn primary" onClick={() => { setNewCode(''); setOpen('new'); }}><Plus aria-hidden />Cadastrar peça</button></>}</PageHead>
      {open === 'entry' && <Entry parts={data} onClose={() => setOpen(null)} onSaved={reload} onUnknown={(code) => { setNewCode(code); setOpen('new'); }} />}
      {open === 'new' && <PartForm code={newCode} onClose={() => setOpen(null)} onSaved={async () => { await reload(); setOpen(null); }} />}
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar peças" placeholder="Nome, código ou modelo do aparelho" value={term} onChange={(e) => setTerm(e.target.value)}
        onKeyDown={(e) => { const found = e.key === 'Enter' ? findByCode(data ?? [], term) : []; if (found.length === 1) setOpen(found[0]!.id); }} /></div>
      {low > 0 && <div className="filters"><button aria-pressed={onlyLow} onClick={() => setOnlyLow(!onlyLow)}>Precisa repor <b>{low}</b></button></div>}
      {!shown ? <Loading error={error} retry={reload} /> : shown.length ? <ul className="card team">{shown.map((p) => (
        <li key={p.id}>{open === p.id ? <PartDetail part={p} onClose={() => setOpen(null)} onSaved={reload} /> : <>
          <div><strong>{p.name}</strong><small>{[p.sku, p.supplier, `venda ${money(p.priceCents)}`, `custo ${money(p.costCents)}`].filter(Boolean).join(', ')}</small>{p.fits && <small>Serve em: {p.fits}</small>}{p.reserved > 0 && <small>{p.reserved === 1 ? '1 separada' : `${p.reserved} separadas`} para ordens aprovadas, {p.quantity - p.reserved} {p.quantity - p.reserved === 1 ? 'livre' : 'livres'}</small>}</div>
          {!p.active ? <span className="status">Fora de uso</span> : isLow(p) && <span className="status s-awaiting_approval">Repor</span>}
          <strong className="total" aria-label={`${p.quantity} em estoque`}>{p.quantity}</strong>
          <button className="btn" onClick={() => setOpen(p.id)} aria-label={`Abrir ${p.name}`}>Abrir</button></>}</li>
      ))}</ul> : <Empty icon={<Boxes />}><p>{data?.length ? 'Nenhuma peça encontrada.' : 'Cadastre as peças que você costuma usar nos consertos, ou importe a nota do fornecedor.'}</p></Empty>}
    </>
  );
}

interface EntryRow { part: Part; quantity: string }
/** Conferência de uma compra: cada leitura soma uma unidade. */
function Entry({ parts, onClose, onSaved, onUnknown }: { parts: Part[] | undefined; onClose: () => void; onSaved: () => Promise<void>; onUnknown: (code: string) => void }) {
  const { busy, error, run } = useAction();
  const [rows, setRows] = useState<EntryRow[]>([]);
  const add = (part: Part) => {
    setRows((all) => (all.some((r) => r.part.id === part.id)
      ? all.map((r) => (r.part.id === part.id ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r)) : [...all, { part, quantity: '1' }]));
  };
  const valid = rows.length > 0 && rows.every((r) => /^[1-9]\d{0,3}$/.test(r.quantity));
  const units = rows.reduce((n, r) => n + (Number(r.quantity) || 0), 0);
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const { reason } = formValues(e.currentTarget);
      void run(async () => {
        await api('POST', '/parts/entries', { reason, items: rows.map((r) => ({ partId: r.part.id, quantity: Number(r.quantity) })) });
        setRows([]);
        await onSaved();
      }, units === 1 ? 'Entrada de 1 unidade registrada' : `Entrada de ${units} unidades registrada`);
    }}>
      <h2>Dar entrada</h2>
      <div className="grid"><CodeField parts={parts} onFound={add} notFound={(code) => (rows.length ? 'Registre esta entrada e depois cadastre a peça.' : <button type="button" className="link" onClick={() => onUnknown(code)}>Cadastrar com este código</button>)} />
        <div className="field"><label htmlFor="entry-part">Ou escolha a peça</label><select id="entry-part" value="" onChange={(e) => { const part = parts?.find((p) => p.id === Number(e.target.value)); if (part) add(part); }}>
          <option value="">Peça…</option>{parts?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div></div>
      {rows.length > 0 && <ul className="team">{rows.map((r) => (
        <li key={r.part.id}><div><strong>{r.part.name}</strong><small>{r.part.quantity} em estoque</small></div>
          <input className="short" aria-label={`Quantidade de ${r.part.name}`} inputMode="numeric" value={r.quantity} onChange={(e) => setRows((all) => all.map((x) => (x.part.id === r.part.id ? { ...x, quantity: e.target.value } : x)))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
          <button type="button" className="icon-btn" aria-label={`Remover ${r.part.name}`} onClick={() => setRows((all) => all.filter((x) => x.part.id !== r.part.id))}><Trash2 aria-hidden /></button></li>
      ))}</ul>}
      <div className="half"><Field label="Motivo" name="reason" required maxLength={200} defaultValue="Compra" error={error} /></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy || !valid}>Registrar entrada</button><button type="button" className="btn" onClick={() => { if (!rows.length || confirm('Descartar esta entrada?')) onClose(); }}>Fechar</button></div>
      <p className="muted">O gasto com a compra é registrado à parte, no Caixa.</p>
    </form>
  );
}

function PartForm({ part, code, onClose, onSaved }: { part?: Part; code?: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const { can } = useSession();
  const editable = can('stock') || can('prices');
  const { busy, error, run } = useAction();
  const save = (values: Record<string, string>, active: boolean) => run(async () => {
    const body = { name: values.name, sku: values.sku, minQuantity: Number(values.minQuantity), costCents: readMoney(values, 'costCents'), priceCents: readMoney(values, 'priceCents'), supplier: values.supplier, fits: values.fits, active };
    await (part ? api('PUT', `/parts/${part.id}`, body) : api('POST', '/parts', { ...body, quantity: Number(values.quantity) }));
    await onSaved();
  }, 'Peça salva');
  return (
    <form className={part ? 'stack' : 'card stack'} onSubmit={(e) => { e.preventDefault(); void save(formValues(e.currentTarget), part?.active ?? true); }}>
      {!part && <h2>Nova peça</h2>}
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={200} defaultValue={part?.name} error={error} />
        <Field label="Código" name="sku" maxLength={60} defaultValue={part?.sku ?? code} hint="Pode ser lido com o leitor de código de barras" error={error}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        {!part && <Field label="Quantidade atual" name="quantity" type="number" min={0} required defaultValue={0} error={error} />}
        <Field label="Avisar quando chegar a" name="minQuantity" type="number" min={0} required defaultValue={part?.minQuantity ?? 1} error={error} />
        <Field label="Fornecedor" name="supplier" maxLength={200} defaultValue={part?.supplier} hint="Separa a lista de compras" error={error} />
        <Field label="Custo em reais" name="costCents" inputMode="decimal" required readOnly={!can('prices')} defaultValue={centsToInput(part?.costCents ?? 0)} error={error} />
        <Field label="Preço de venda em reais" name="priceCents" inputMode="decimal" required readOnly={!can('prices')} defaultValue={centsToInput(part?.priceCents ?? 0)} error={error} />
      </div>
      <Area label="Serve nos modelos" name="fits" rows={2} maxLength={1000} defaultValue={part?.fits} hint="Separe por vírgula, como Galaxy A12, Galaxy A13. A peça aparece primeiro nas ordens desses aparelhos." error={error} />
      <Alert error={error} />
      <div className="actions">{editable && <button className="btn primary" disabled={busy}>Salvar</button>}<button type="button" className="btn" onClick={onClose}>Fechar</button>
        {part && editable && <button type="button" className="btn" disabled={busy} onClick={(e) => save(formValues(e.currentTarget.form!), !part.active)}>{part.active ? 'Tirar de uso' : 'Voltar a usar'}</button>}</div>
    </form>
  );
}

function PartDetail({ part, onClose, onSaved }: { part: Part; onClose: () => void; onSaved: () => Promise<void> }) {
  const history = useGet<StockMovement[]>(`/parts/${part.id}/movements`);
  const { busy, error, run } = useAction();
  const { can } = useSession();
  return (
    <div className="stack edit">
      <PartForm part={part} onClose={onClose} onSaved={onSaved} />
      <h3>{can('stock') ? 'Movimentar estoque: ' : ''}{part.quantity} em mãos</h3>
      {can('stock') && <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = formValues(form);
        const sign = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'out' ? -1 : 1;
        void run(async () => {
          const quantity = Number(values.delta);
          if (!Number.isInteger(quantity) || quantity < 1) throw new ApiError(0, 'Informe a quantidade.', { delta: 'Informe um número inteiro.' });
          await api('POST', `/parts/${part.id}/movements`, { delta: sign * quantity, reason: values.reason });
          form.reset();
          await Promise.all([onSaved(), history.reload()]);
        }, 'Movimento registrado');
      }}>
        <div className="grid">
          <Field label="Quantidade" name="delta" type="number" min={1} required error={error} />
          <Field label="Motivo" name="reason" required maxLength={200} placeholder="Compra, perda, contagem" error={error} />
        </div>
        <div className="actions"><button className="btn" value="in" disabled={busy}>Dar entrada</button><button className="btn" value="out" disabled={busy}>Dar saída</button></div>
        <Alert error={error} />
      </form>}
      {!history.data ? <Loading error={history.error} retry={history.reload} /> : history.data.length > 0 && <ol className="events">{history.data.map((m) => (
        <li key={m.id}><p><strong>{m.delta > 0 ? `+${m.delta}` : m.delta}</strong> {m.reason} {m.orderId && <Link to={`/ordens/${m.orderId}`}>{osNumber(m.orderId)}</Link>}</p><small>{formatDateTime(m.createdAt)}, {m.author}</small></li>
      ))}</ol>}
    </div>
  );
}

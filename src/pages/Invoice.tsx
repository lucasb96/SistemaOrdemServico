import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { money, type Part } from '../../shared/domain.ts';
import { type Invoice, readInvoice } from '../../shared/nfe.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, centsToInput, formatDate, formatDateTime, parseMoney, useAction, useGet } from '../lib.ts';
import { Alert, Loading, PageHead } from '../ui.tsx';

interface Row { include: boolean; partId: number | null; name: string; sku: string; unit: string; quantity: string; cost: string; price: string }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function ImportInvoice() {
  const parts = useGet<Part[]>('/parts');
  const { busy, error, run } = useAction();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [entered, setEntered] = useState<{ createdAt: string; author: string } | null>(null);
  if (!parts.data) return <Loading error={parts.error} retry={parts.reload} />;
  return (
    <>
      <PageHead title="Importar nota do fornecedor" subtitle="Cadastra as peças e dá entrada no estoque com a quantidade e o custo da nota."><Link className="btn" to="/estoque">Voltar às peças</Link></PageHead>
      <section className="card stack">
        <div className="actions"><div className="picker"><input id="nfe" className="sr-only" type="file" accept=".xml,text/xml,application/xml" disabled={busy} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setInvoice(null);
          void run(async () => {
            if (file.size > 5_000_000) throw new ApiError(0, 'O arquivo é grande demais para ser o XML de uma nota.');
            let note: Invoice;
            try { note = readInvoice(await file.text()); } catch (e) { throw new ApiError(0, (e as Error).message); }
            setEntered(note.key ? await api('GET', `/invoices/${note.key}`) : null);
            setInvoice(note);
          });
        }} /><label htmlFor="nfe" className={invoice ? 'btn' : 'btn primary'}><FileUp aria-hidden />{invoice ? 'Escolher outra nota' : 'Escolher o XML da nota'}</label></div>
          {!invoice && <p className="muted">O fornecedor manda o arquivo XML por e-mail junto com a nota. O PDF não serve.</p>}</div>
        <Alert error={error} />
      </section>
      {invoice && (entered ? <p className="alert" role="alert">Esta nota já entrou no estoque em {formatDateTime(entered.createdAt)}, por {entered.author}.</p>
        : <Review key={invoice.key || invoice.number} invoice={invoice} parts={parts.data} />)}
    </>
  );
}

function Review({ invoice, parts }: { invoice: Invoice; parts: Part[] }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [rows, setRows] = useState<Row[]>(() => invoice.items.map((i) => {
    const part = parts.find((p) => p.active && i.code && same(p.sku, i.code)) ?? parts.find((p) => p.active && same(p.name, i.name));
    return { include: true, partId: part?.id ?? null, name: i.name, sku: i.code, unit: i.unit, quantity: Number.isInteger(i.quantity) ? String(i.quantity) : '', cost: centsToInput(i.costCents), price: part ? '' : centsToInput(0) };
  }));
  const [margin, setMargin] = useState('');
  const [updateCosts, setUpdateCosts] = useState(true);
  const [withBills, setWithBills] = useState(user.role === 'admin' && invoice.installments.length > 0);
  const change = (index: number, patch: Partial<Row>) => setRows((all) => all.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.include);
  const valid = (r: Row) => /^[1-9]\d{0,4}$/.test(r.quantity) && parseMoney(r.cost) !== null && (r.partId !== null || (r.name.trim() !== '' && parseMoney(r.price) !== null));
  const percent = parseMoney(margin);
  const unpriced = chosen.filter((r) => r.partId === null && !parseMoney(r.price)).length;
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      if (unpriced && !confirm(`${unpriced === 1 ? 'Uma peça nova está' : `${unpriced} peças novas estão`} sem preço de venda. Importar mesmo assim?`)) return;
      void run(async () => {
        await api('POST', '/parts/invoice', { key: invoice.key, number: invoice.number, supplier: invoice.supplier, updateCosts, bills: withBills ? invoice.installments : [],
          items: chosen.map((r) => ({ partId: r.partId, name: r.partId === null ? r.name : parts.find((p) => p.id === r.partId)!.name, sku: r.sku, quantity: Number(r.quantity), costCents: parseMoney(r.cost)!, priceCents: r.partId === null ? parseMoney(r.price)! : 0 })) });
        void navigate('/estoque');
      }, `Nota ${invoice.number} entrou no estoque`);
    }}>
      <div className="split"><div><h2>Nota {invoice.number}</h2><p className="muted">{invoice.supplier}{invoice.issued && `, emitida em ${formatDate(invoice.issued)}`}</p></div><strong className="total">{money(invoice.totalCents)}</strong></div>
      <div className="actions"><div className="field"><label htmlFor="margin">Margem das peças novas em %</label><input id="margin" inputMode="decimal" placeholder="80" value={margin} onChange={(e) => setMargin(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} /></div>
        <button type="button" className="btn end" disabled={percent === null} onClick={() => setRows((all) => all.map((r) => (r.partId === null && parseMoney(r.cost) !== null ? { ...r, price: centsToInput(Math.round(parseMoney(r.cost)! * (1 + percent! / 10_000))) } : r)))}>Calcular preços</button></div>
      <table className="lines import-table"><thead><tr><th><span className="sr-only">Importar</span></th><th>Produto da nota</th><th>Peça no estoque</th><th>Quantidade</th><th>Custo unitário</th><th>Preço de venda</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} className={r.include ? undefined : 'skipped'}>
            <td><input type="checkbox" checked={r.include} aria-label={`Importar ${invoice.items[i]!.name}`} onChange={(e) => change(i, { include: e.target.checked })} /></td>
            <td>{r.partId === null ? <input aria-label="Nome da peça nova" maxLength={200} value={r.name} disabled={!r.include} onChange={(e) => change(i, { name: e.target.value })} /> : <strong>{invoice.items[i]!.name}</strong>}<small>{r.sku ? `Código ${r.sku}` : 'Sem código de barras na nota'}</small></td>
            <td><select aria-label={`Peça no estoque para ${invoice.items[i]!.name}`} disabled={!r.include} value={r.partId ?? ''} onChange={(e) => change(i, { partId: e.target.value ? Number(e.target.value) : null, price: r.price || centsToInput(0) })}>
              <option value="">Cadastrar como peça nova</option>{parts.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
            <td data-label="Quantidade"><input className="qty" aria-label="Quantidade" inputMode="numeric" disabled={!r.include} aria-invalid={r.include && !/^[1-9]\d{0,4}$/.test(r.quantity)} value={r.quantity} onChange={(e) => change(i, { quantity: e.target.value })} /><small>{Number.isInteger(invoice.items[i]!.quantity) ? r.unit : `Na nota: ${invoice.items[i]!.quantity.toLocaleString('pt-BR')} ${r.unit}`}</small></td>
            <td data-label="Custo unitário"><input className="money" aria-label="Custo unitário em reais" inputMode="decimal" disabled={!r.include} value={r.cost} onChange={(e) => change(i, { cost: e.target.value })} /></td>
            <td data-label="Preço de venda">{r.partId === null ? <input className="money" aria-label="Preço de venda em reais" inputMode="decimal" disabled={!r.include} value={r.price} onChange={(e) => change(i, { price: e.target.value })} /> : <small>{money(parts.find((p) => p.id === r.partId)!.priceCents)}, não muda</small>}</td>
          </tr>
        ))}</tbody></table>
      <p className="muted">O custo já soma frete, IPI e substituição tributária da nota, e desconta os descontos.</p>
      <label className="check"><input type="checkbox" checked={updateCosts} onChange={(e) => setUpdateCosts(e.target.checked)} />Atualizar o custo das peças que já existem</label>
      {user.role === 'admin' && invoice.installments.length > 0 && <label className="check"><input type="checkbox" checked={withBills} onChange={(e) => setWithBills(e.target.checked)} />
        <span>Lançar em Contas a pagar: {invoice.installments.map((b) => `${money(b.amountCents)} em ${formatDate(b.due)}`).join(', ')}</span></label>}
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy || !chosen.length || !chosen.every(valid)}>Dar entrada em {chosen.length} {chosen.length === 1 ? 'produto' : 'produtos'}</button>
        {!chosen.every(valid) && <span className="muted">Confira as quantidades e os valores.</span>}</div>
    </form>
  );
}

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { METHOD_LABEL, type Method, METHODS, money, type Part, type Sale, shopPix, totalCents } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, formatDateTime, parseMoney, today, useAction, useGet } from '../lib.ts';
import { PixBox } from '../Qr.tsx';
import { Alert, Loading, MethodSelect, PageHead } from '../ui.tsx';
import { CodeField } from './Scan.tsx';

/** Com uma forma só, o valor é sempre o total da venda e não precisa ser digitado. */
interface Payment { method: Method; amount: string }
interface Row { key: number; description: string; quantity: string; price: string; partId: number | null }
let nextKey = 0;
export const saleMethods = (s: Sale) => s.payments.map((p) => (s.payments.length > 1 ? `${METHOD_LABEL[p.method]} ${money(p.amountCents)}` : METHOD_LABEL[p.method])).join(' e ');

export function Sales() {
  const day = today();
  const sales = useGet<Sale[]>(`/sales/${day}`);
  const parts = useGet<Part[]>('/parts');
  const { shop } = useSession();
  const { busy, error, run } = useAction();
  const undo = useAction();
  const [rows, setRows] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Payment[]>([{ method: 'cash', amount: '' }]);
  const [sold, setSold] = useState(0);
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const items = rows.filter((r) => r.description.trim() && /^[1-9]\d{0,3}$/.test(r.quantity) && parseMoney(r.price) !== null)
    .map((r) => ({ description: r.description, quantity: Number(r.quantity), unitCents: parseMoney(r.price)!, partId: r.partId }));
  const total = totalCents(items);
  const split = payments.length > 1;
  const paid = payments.map((p) => ({ method: p.method, amountCents: split ? parseMoney(p.amount) ?? 0 : total }));
  const missing = total - paid.reduce((n, p) => n + p.amountCents, 0);
  const ready = items.length === rows.length && total > 0;
  const complete = ready && missing === 0 && paid.every((p) => p.amountCents > 0);
  const pixCents = complete ? paid.find((p) => p.method === 'pix')?.amountCents : undefined;
  const pix = pixCents ? shopPix(shop, 'VENDA', pixCents) : null;
  const setPayment = (index: number, patch: Partial<Payment>) => setPayments((all) => all.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const free = METHODS.filter((m) => !payments.some((p) => p.method === m));
  const addPart = (part: Part) => {
    const existing = rows.find((r) => r.partId === part.id);
    if (existing) change(existing.key, { quantity: String((Number(existing.quantity) || 0) + 1) });
    else setRows((all) => [...all, { key: nextKey++, description: part.name, quantity: '1', price: centsToInput(part.priceCents), partId: part.id }]);
  };
  const scan = (part: Part) => {
    const inCart = Number(rows.find((r) => r.partId === part.id)?.quantity) || 0;
    if (inCart >= part.quantity) return part.quantity ? `${part.name}: só há ${part.quantity} em estoque.` : `${part.name} está sem estoque.`;
    addPart(part);
  };
  const received = sales.data?.filter((s) => !s.voided).reduce((n, s) => n + s.totalCents, 0) ?? 0;
  return (
    <>
      <PageHead title="Venda de balcão" subtitle="Produtos vendidos sem ordem de serviço." />
      <div className="columns">
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api('POST', '/sales', { payments: paid, items });
            setRows([]); setPayments([{ method: 'cash', amount: '' }]); setSold((n) => n + 1);
            await Promise.all([sales.reload(), parts.reload()]);
          }, `Venda de ${money(total)} registrada`);
        }}>
          <h2>Nova venda</h2>
          <CodeField key={sold} parts={parts.data} onFound={scan} />
          <div className="actions">
            <select className="from-stock" aria-label="Adicionar produto do estoque" value="" onChange={(e) => { const part = parts.data?.find((p) => p.id === Number(e.target.value)); if (part) addPart(part); }}>
              <option value="">Produto do estoque…</option>
              {parts.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id} disabled={!p.quantity}>{p.name}, {money(p.priceCents)} ({p.quantity} em estoque)</option>)}</select>
            <button type="button" className="btn" onClick={() => setRows((all) => [...all, { key: nextKey++, description: '', quantity: '1', price: '', partId: null }])}><Plus aria-hidden />Item avulso</button>
          </div>
          {rows.length ? <div className="items">{rows.map((r, i) => (
            <div className="item sale-item" key={r.key} role="group" aria-label={`Item ${i + 1}`}>
              <input aria-label="Descrição" placeholder="Descrição" maxLength={200} value={r.description} onChange={(e) => change(r.key, { description: e.target.value })} />
              <input aria-label="Quantidade" inputMode="numeric" value={r.quantity} onChange={(e) => change(r.key, { quantity: e.target.value })} />
              <input aria-label="Valor unitário em reais" inputMode="decimal" placeholder="0,00" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remover item ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}><Trash2 aria-hidden /></button>
            </div>))}</div> : <p className="muted">Escolha um produto do estoque ou adicione um item avulso. Cadastre capinhas, películas e carregadores em Estoque.</p>}
          <div className="split"><h3>Total</h3><strong className="total">{money(total)}</strong></div>
          {split ? <fieldset className="stack tight"><legend>Pagamento dividido</legend>{payments.map((p, i) => (
            <div className="pay-row" key={i}>
              <MethodSelect id={`sale-method-${i}`} aria-label={`Forma ${i + 1}`} value={p.method} onChange={(e) => setPayment(i, { method: e.target.value as Method })} />
              <input aria-label={`Valor em ${METHOD_LABEL[p.method]}`} inputMode="decimal" placeholder="0,00" value={p.amount} onChange={(e) => setPayment(i, { amount: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remover forma ${i + 1}`} onClick={() => setPayments((all) => all.filter((_, x) => x !== i))}><Trash2 aria-hidden /></button></div>))}
            {ready && missing !== 0 && <p className="field-error" role="status">{missing > 0 ? 'Faltam' : 'Passam'} {money(Math.abs(missing))}</p>}</fieldset>
            : <div className="field half"><label htmlFor="sale-method">Forma de pagamento</label><MethodSelect id="sale-method" value={payments[0]!.method} onChange={(e) => setPayment(0, { method: e.target.value as Method })} /></div>}
          {ready && free.length > 0 && <div><button type="button" className="btn quiet" onClick={() => setPayments((all) => [...all, { method: free[0]!, amount: split && missing > 0 ? centsToInput(missing) : '' }])}><Plus aria-hidden />{split ? 'Outra forma' : 'Dividir pagamento'}</button></div>}
          {pix && <><PixBox code={pix} cents={pixCents!} /><p className="muted">Confira o recebimento no aplicativo do banco antes de registrar.</p></>}
          <Alert error={error} />
          <button className="btn primary big" disabled={busy || !complete}>Registrar venda</button>
        </form>
        <section className="card stack"><div className="split"><h2>Vendas de hoje</h2><strong className="total">{money(received)}</strong></div>
          {!sales.data ? <Loading error={sales.error} retry={sales.reload} /> : sales.data.length ? <ul className="team">{[...sales.data].reverse().map((s) => (
            <li key={s.id} className={s.voided ? 'voided' : undefined}><div><strong>{money(s.totalCents)}</strong><span className="block">{s.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.description}` : i.description)).join(', ')}</span>
              <small>{saleMethods(s)}, {formatDateTime(s.createdAt)}, {s.author}{s.voided && ', cancelada'}</small></div>
              {!s.voided && <button className="btn" disabled={undo.busy} aria-label={`Cancelar venda de ${money(s.totalCents)}`} onClick={() => {
                if (confirm(`Cancelar a venda de ${money(s.totalCents)}? Os produtos voltam ao estoque.`)) void undo.run(async () => { await api('POST', `/sales/${s.id}/void`); await Promise.all([sales.reload(), parts.reload()]); }, 'Venda cancelada');
              }}>Cancelar</button>}</li>
          ))}</ul> : <p className="muted">Nenhuma venda hoje.</p>}
          <Alert error={undo.error} />
        </section>
      </div>
    </>
  );
}

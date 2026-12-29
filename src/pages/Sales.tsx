import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { type Method, METHOD_LABEL, METHODS, money, type Part, type Sale, shopPix, totalCents } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, formatDateTime, parseMoney, today, useAction, useGet } from '../lib.ts';
import { PixBox } from '../Qr.tsx';
import { Alert, Loading } from '../ui.tsx';
import { CodeField } from './Scan.tsx';

interface Row { key: number; description: string; quantity: string; price: string; partId: number | null }
let nextKey = 0;

export function Sales() {
  const day = today();
  const sales = useGet<Sale[]>(`/sales/${day}`);
  const parts = useGet<Part[]>('/parts');
  const { shop } = useSession();
  const { busy, error, run } = useAction();
  const undo = useAction();
  const [rows, setRows] = useState<Row[]>([]);
  const [method, setMethod] = useState<Method>('cash');
  const [done, setDone] = useState('');
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const items = rows.filter((r) => r.description.trim() && /^[1-9]\d{0,3}$/.test(r.quantity) && parseMoney(r.price) !== null)
    .map((r) => ({ description: r.description, quantity: Number(r.quantity), unitCents: parseMoney(r.price)!, partId: r.partId }));
  const total = totalCents(items);
  const complete = items.length === rows.length && total > 0;
  const pix = method === 'pix' && complete ? shopPix(shop, 'VENDA', total) : null;
  const addPart = (part: Part) => {
    setDone('');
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
      <div className="page-head"><h1>Venda de balcão</h1></div>
      <div className="columns">
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api('POST', '/sales', { method, items });
            setRows([]); setDone(`Venda de ${money(total)} registrada`);
            await Promise.all([sales.reload(), parts.reload()]);
          });
        }}>
          <h2>Nova venda</h2>
          <CodeField key={done} parts={parts.data} onFound={scan} />
          <div className="actions">
            <select className="from-stock" aria-label="Adicionar produto do estoque" value="" onChange={(e) => { const part = parts.data?.find((p) => p.id === Number(e.target.value)); if (part) addPart(part); }}>
              <option value="">Produto do estoque…</option>
              {parts.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id} disabled={!p.quantity}>{p.name}, {money(p.priceCents)} ({p.quantity} em estoque)</option>)}</select>
            <button type="button" className="btn" onClick={() => { setDone(''); setRows((all) => [...all, { key: nextKey++, description: '', quantity: '1', price: '', partId: null }]); }}><Plus aria-hidden />Item avulso</button>
          </div>
          {rows.length ? <div className="items">{rows.map((r, i) => (
            <div className="item sale-item" key={r.key} role="group" aria-label={`Item ${i + 1}`}>
              <input aria-label="Descrição" placeholder="Descrição" maxLength={200} value={r.description} onChange={(e) => change(r.key, { description: e.target.value })} />
              <input aria-label="Quantidade" inputMode="numeric" value={r.quantity} onChange={(e) => change(r.key, { quantity: e.target.value })} />
              <input aria-label="Valor unitário em reais" inputMode="decimal" placeholder="0,00" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remover item ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}><Trash2 aria-hidden /></button>
            </div>))}</div> : <p className="muted">Escolha um produto do estoque ou adicione um item avulso. Cadastre capinhas, películas e carregadores em Estoque.</p>}
          <div className="split">
            <div className="field"><label htmlFor="sale-method">Forma de pagamento</label><select id="sale-method" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></div>
            <strong className="total">{money(total)}</strong></div>
          {pix && <><PixBox code={pix} cents={total} /><p className="muted">Confira o recebimento no aplicativo do banco antes de registrar.</p></>}
          <Alert error={error} />
          <div className="actions"><button className="btn primary" disabled={busy || !complete}>Registrar venda</button><span className="muted" role="status">{done}</span></div>
        </form>
        <section className="card stack"><div className="split"><h2>Vendas de hoje</h2><strong className="total">{money(received)}</strong></div>
          {!sales.data ? <Loading error={sales.error} retry={sales.reload} /> : sales.data.length ? <ul className="team">{[...sales.data].reverse().map((s) => (
            <li key={s.id} className={s.voided ? 'voided' : undefined}><div><strong>{money(s.totalCents)}</strong><span className="block">{s.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.description}` : i.description)).join(', ')}</span>
              <small>{METHOD_LABEL[s.method]}, {formatDateTime(s.createdAt)}, {s.author}{s.voided && ', cancelada'}</small></div>
              {!s.voided && <button className="btn" disabled={undo.busy} aria-label={`Cancelar venda de ${money(s.totalCents)}`} onClick={() => {
                if (confirm(`Cancelar a venda de ${money(s.totalCents)}? Os produtos voltam ao estoque.`)) void undo.run(async () => { await api('POST', `/sales/${s.id}/void`); await Promise.all([sales.reload(), parts.reload()]); });
              }}>Cancelar</button>}</li>
          ))}</ul> : <p className="muted">Nenhuma venda hoje.</p>}
          <Alert error={undo.error} />
        </section>
      </div>
    </>
  );
}

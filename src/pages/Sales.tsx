import { Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { type Customer, METHOD_LABEL, type Method, METHODS, money, type Part, type Sale, shopPix, totalCents, type UsedDevice, usedName } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, formValues, osNumber, parseMoney, today, useAction, useGet } from '../lib.ts';
import { PixBox } from '../Qr.tsx';
import { Alert, Loading, MethodSelect, PageHead } from '../ui.tsx';
import { CustomerPicker, customerBody } from './CustomerPicker.tsx';
import { type Exchange, SaleRows } from './Sale.tsx';
import { CodeField } from './Scan.tsx';

/** Com uma forma só, o valor é sempre o total da venda e não precisa ser digitado. */
interface Payment { method: Method; amount: string }
interface Row { key: number; description: string; quantity: string; price: string; partId: number | null; deviceId: number | null }
let nextKey = 0;

export function Sales() {
  const day = today();
  const sales = useGet<Sale[]>(`/sales/${day}`);
  const parts = useGet<Part[]>('/parts');
  const { shop } = useSession();
  const { busy, error, run } = useAction();
  const [rows, setRows] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Payment[]>([{ method: 'cash', amount: '' }]);
  const [sold, setSold] = useState(0);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [identify, setIdentify] = useState(false);
  const [refundMethod, setRefundMethod] = useState<Method>('cash');
  const used = useGet<UsedDevice[]>('/used');
  const navigate = useNavigate();
  const exchange = (useLocation().state as { exchange?: Exchange } | null)?.exchange ?? null;
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const items = rows.filter((r) => r.description.trim() && /^[1-9]\d{0,3}$/.test(r.quantity) && parseMoney(r.price) !== null)
    .map((r) => ({ description: r.description, quantity: Number(r.quantity), unitCents: parseMoney(r.price)!, partId: r.partId, deviceId: r.deviceId }));
  const total = totalCents(items);
  const credit = Math.min(exchange?.valueCents ?? 0, total);
  const due = total - credit;
  const refund = total ? (exchange?.valueCents ?? 0) - credit : 0;
  const split = payments.length > 1;
  const paid = !due ? [] : payments.map((p) => ({ method: p.method, amountCents: split ? parseMoney(p.amount) ?? 0 : due }));
  const missing = due - paid.reduce((n, p) => n + p.amountCents, 0);
  const ready = items.length === rows.length && total > 0;
  const complete = ready && missing === 0 && paid.every((p) => p.amountCents > 0);
  const pixCents = complete ? paid.find((p) => p.method === 'pix')?.amountCents : undefined;
  const pix = pixCents ? shopPix(shop, 'VENDA', pixCents) : null;
  const setPayment = (index: number, patch: Partial<Payment>) => setPayments((all) => all.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const free = METHODS.filter((m) => !payments.some((p) => p.method === m));
  const addPart = (part: Part) => {
    const existing = rows.find((r) => r.partId === part.id);
    if (existing) change(existing.key, { quantity: String((Number(existing.quantity) || 0) + 1) });
    else setRows((all) => [...all, { key: nextKey++, description: part.name, quantity: '1', price: centsToInput(part.priceCents), partId: part.id, deviceId: null }]);
  };
  const forSale = used.data?.filter((d) => !d.saleId && !rows.some((r) => r.deviceId === d.id)) ?? [];
  const scan = (part: Part) => {
    const inCart = Number(rows.find((r) => r.partId === part.id)?.quantity) || 0;
    if (inCart >= part.quantity) return part.quantity ? `${part.name}: só há ${part.quantity} em estoque.` : `${part.name} está sem estoque.`;
    addPart(part);
  };
  const received = sales.data?.filter((s) => !s.voided).reduce((n, s) => n + s.totalCents, 0) ?? 0;
  return (
    <>
      <PageHead title="Venda de balcão" subtitle="Produtos vendidos sem ordem de serviço."><Link className="btn" to="/vendas/historico"><Search aria-hidden />Procurar venda</Link></PageHead>
      <div className="columns">
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          const { warrantyDays, ...values } = formValues(e.currentTarget);
          void run(async () => {
            const { id } = await api<{ id: number }>('POST', '/sales', { payments: paid, items, warrantyDays: Number(warrantyDays), ...((customer || identify) && customerBody(customer, values)),
              ...(exchange && { exchange: { saleId: exchange.saleId, items: exchange.items, reason: exchange.reason, method: refund > 0 ? refundMethod : null } }) });
            setRows([]); setPayments([{ method: 'cash', amount: '' }]); setSold(id); setCustomer(null); setIdentify(false);
            if (exchange) void navigate('/vendas', { replace: true, state: null });
            await Promise.all([sales.reload(), parts.reload(), used.reload()]);
          }, exchange ? 'Troca registrada' : `Venda de ${money(total)} registrada`);
        }}>
          <h2>{exchange ? `Troca da venda ${osNumber(exchange.saleId)}` : 'Nova venda'}</h2>
          {sold > 0 && !rows.length && !exchange && <div className="next"><p>Venda {osNumber(sold)} registrada.</p><div className="actions"><Link className="btn" to={`/vendas/${sold}`}>Ver venda</Link><Link className="btn primary" to={`/vendas/${sold}/recibo`}>Imprimir recibo</Link></div></div>}
          {exchange && <div className="note split"><p>Voltando: {exchange.summary}. Crédito de <strong>{money(exchange.valueCents)}</strong>.</p><button type="button" className="btn" onClick={() => void navigate(`/vendas/${exchange.saleId}`)}>Desistir da troca</button></div>}
          <CodeField key={sold} parts={parts.data} onFound={scan} />
          <div className="actions">
            <select className="from-stock" aria-label="Adicionar produto do estoque" value="" onChange={(e) => { const part = parts.data?.find((p) => p.id === Number(e.target.value)); if (part) addPart(part); }}>
              <option value="">Produto do estoque…</option>
              {parts.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id} disabled={!p.quantity}>{p.name}, {money(p.priceCents)} ({p.quantity} em estoque)</option>)}</select>
            {forSale.length > 0 && <select className="from-stock" aria-label="Adicionar aparelho usado" value="" onChange={(e) => { const d = forSale.find((x) => x.id === Number(e.target.value)); if (d) setRows((all) => [...all, { key: nextKey++, description: usedName(d), quantity: '1', price: centsToInput(d.priceCents), partId: null, deviceId: d.id }]); }}>
              <option value="">Aparelho usado…</option>{forSale.map((d) => <option key={d.id} value={d.id}>{[d.brand, d.model].filter(Boolean).join(' ')}, {money(d.priceCents)}</option>)}</select>}
            <button type="button" className="btn" onClick={() => setRows((all) => [...all, { key: nextKey++, description: '', quantity: '1', price: '', partId: null, deviceId: null }])}><Plus aria-hidden />Item avulso</button>
          </div>
          {rows.length ? <div className="items">{rows.map((r, i) => (
            <div className="item sale-item" key={r.key} role="group" aria-label={`Item ${i + 1}`}>
              <input aria-label="Descrição" placeholder="Descrição" maxLength={200} value={r.description} onChange={(e) => change(r.key, { description: e.target.value })} />
              <input aria-label="Quantidade" inputMode="numeric" value={r.quantity} readOnly={r.deviceId !== null} onChange={(e) => change(r.key, { quantity: e.target.value })} />
              <input aria-label="Valor unitário em reais" inputMode="decimal" placeholder="0,00" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remover item ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}><Trash2 aria-hidden /></button>
            </div>))}</div> : <p className="muted">Escolha um produto do estoque ou adicione um item avulso. Cadastre capinhas, películas e carregadores em Peças.</p>}
          <div className="split"><h3>Total</h3><strong className="total">{money(total)}</strong></div>
          {exchange && total > 0 && <dl className="sums"><div><dt>Crédito da troca</dt><dd>{money(credit)}</dd></div><div><dt>{refund ? 'Devolver ao cliente' : 'Falta pagar'}</dt><dd>{money(refund || due)}</dd></div></dl>}
          {refund > 0 && <div className="field half"><label htmlFor="refund-method">Devolver em</label><MethodSelect id="refund-method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as Method)} /></div>}
          {exchange && !due ? null : split ? <fieldset className="stack tight"><legend>Pagamento dividido</legend>{payments.map((p, i) => (
            <div className="pay-row" key={i}>
              <MethodSelect id={`sale-method-${i}`} aria-label={`Forma ${i + 1}`} value={p.method} onChange={(e) => setPayment(i, { method: e.target.value as Method })} />
              <input aria-label={`Valor em ${METHOD_LABEL[p.method]}`} inputMode="decimal" placeholder="0,00" value={p.amount} onChange={(e) => setPayment(i, { amount: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remover forma ${i + 1}`} onClick={() => setPayments((all) => all.filter((_, x) => x !== i))}><Trash2 aria-hidden /></button></div>))}
            {ready && missing !== 0 && <p className="field-error" role="status">{missing > 0 ? 'Faltam' : 'Passam'} {money(Math.abs(missing))}</p>}</fieldset>
            : <div className="field half"><label htmlFor="sale-method">Forma de pagamento</label><MethodSelect id="sale-method" value={payments[0]!.method} onChange={(e) => setPayment(0, { method: e.target.value as Method })} /></div>}
          {ready && due > 0 && free.length > 0 && <div><button type="button" className="btn quiet" onClick={() => setPayments((all) => [...all, { method: free[0]!, amount: split && missing > 0 ? centsToInput(missing) : '' }])}><Plus aria-hidden />{split ? 'Outra forma' : 'Dividir pagamento'}</button></div>}
          {pix && <><PixBox code={pix} cents={pixCents!} /><p className="muted">Confira o recebimento no aplicativo do banco antes de registrar.</p></>}
          {customer || identify ? <fieldset className="stack tight"><legend>Cliente</legend><CustomerPicker value={customer} error={error} onPick={(c) => { setCustomer(c); setIdentify(true); }} />
            <div><button type="button" className="btn quiet" onClick={() => { setCustomer(null); setIdentify(false); }}>Vender sem identificar</button></div></fieldset>
            : <div><button type="button" className="btn" onClick={() => setIdentify(true)}><UserPlus aria-hidden />Identificar cliente</button></div>}
          <div className="field half"><label htmlFor="warranty">Garantia em dias</label><input key={sold} id="warranty" name="warrantyDays" type="number" min={0} max={3650} required defaultValue={shop.saleWarrantyDays} /><small>Sai no recibo. Use 0 para não dar</small></div>
          <Alert error={error} />
          <button className="btn primary big" disabled={busy || !complete}>{exchange ? 'Registrar troca' : 'Registrar venda'}</button>
        </form>
        <section className="card stack"><div className="split"><h2>Vendas de hoje</h2><strong className="total">{money(received)}</strong></div>
          {!sales.data ? <Loading error={sales.error} retry={sales.reload} /> : sales.data.length ? <SaleRows sales={[...sales.data].reverse()} /> : <p className="muted">Nenhuma venda hoje.</p>}
        </section>
      </div>
    </>
  );
}

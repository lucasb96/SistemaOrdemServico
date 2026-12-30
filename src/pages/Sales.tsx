import { CalendarClock, Percent, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { addMonths, type Customer, MAX_SALE_INSTALLMENTS, METHOD_LABEL, type Method, METHODS, money, type Part, type Sale, shopPix, splitCents, totalCents, type UsedDevice, usedName } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, centsToInput, formatDate, formValues, osNumber, parseMoney, today, useAction, useGet } from '../lib.ts';
import { PixBox } from '../Qr.tsx';
import { Alert, Loading, MethodSelect, PageHead } from '../ui.tsx';
import { CustomerPicker, customerBody } from './CustomerPicker.tsx';
import { CASH, PayMethod } from './PayMethod.tsx';
import { type Exchange, SaleRows } from './Sale.tsx';
import { CodeField } from './Scan.tsx';

/** Com uma forma só, o valor é sempre o total da venda e não precisa ser digitado. */
interface Payment { method: Method; installments: number; amount: string }
/** Venda a prazo: em quantas vezes e quando vence a primeira. O que foi digitado em pagamentos é a entrada. */
interface Later { count: string; first: string }
const START: Payment[] = [{ ...CASH, amount: '' }];
interface Row { key: number; description: string; quantity: string; price: string; partId: number | null; deviceId: number | null }
let nextKey = 0;

export function Sales() {
  const day = today();
  const sales = useGet<Sale[]>(`/sales/${day}`);
  const parts = useGet<Part[]>('/parts');
  const { shop, can } = useSession();
  const [later, setLater] = useState<Later | null>(null);
  /** Desconto sobre a venda toda, em reais ou percentual. */
  const [off, setOff] = useState<{ value: string; percent: boolean } | null>(null);
  const { busy, error, run } = useAction();
  const [rows, setRows] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Payment[]>(START);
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
  const gross = totalCents(items);
  const typedOff = off ? parseMoney(off.value.replace('%', '') || '0') : 0;
  const discount = typedOff === null ? 0 : off?.percent ? Math.round((gross * Math.min(typedOff, 10_000)) / 10_000) : typedOff;
  const wrongOff = typedOff === null || (gross > 0 && discount >= gross);
  const total = Math.max(0, gross - discount);
  const credit = Math.min(exchange?.valueCents ?? 0, total);
  const due = total - credit;
  const refund = total ? (exchange?.valueCents ?? 0) - credit : 0;
  const split = payments.length > 1;
  const paid = !due ? [] : payments.map((p) => ({ method: p.method, installments: p.installments, amountCents: split || later ? parseMoney(p.amount) ?? 0 : due }))
    // Sem entrada, a venda toda fica para as parcelas.
    .filter((p, i) => !later || p.amountCents > 0 || (payments[i]!.amount.trim() !== '' && parseMoney(payments[i]!.amount) === null));
  const rest = due - paid.reduce((n, p) => n + p.amountCents, 0);
  const count = Number(later?.count);
  const plan = later && rest > 0 && Number.isInteger(count) && count >= 1 && count <= MAX_SALE_INSTALLMENTS && later.first >= day ? splitCents(rest, count).map((amountCents, i) => ({ due: addMonths(later.first, i), amountCents })) : [];
  const missing = later && plan.length ? 0 : rest;
  const ready = items.length === rows.length && total > 0 && !wrongOff;
  const complete = ready && missing === 0 && (!later || (plan.length > 0 && plan.every((p) => p.amountCents > 0) && (customer !== null || identify))) && paid.every((p) => p.amountCents > 0);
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
  /** Itens do carrinho que passam do que está livre, porque o resto foi separado para ordens. */
  const reserved = rows.filter((r) => { const p = parts.data?.find((x) => x.id === r.partId); return p && Number(r.quantity) <= p.quantity && Number(r.quantity) > p.quantity - p.reserved; });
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
          if (reserved.length && !confirm(`${reserved.map((r) => r.description).join(', ')}: separado para uma ordem aprovada. Se vender, vai faltar para o conserto. Vender mesmo assim?`)) return;
          void run(async () => {
            const { id } = await api<{ id: number }>('POST', '/sales', { payments: paid, installments: plan, items, discountCents: discount, useReserved: reserved.length > 0, warrantyDays: Number(warrantyDays), ...((customer || identify) && customerBody(customer, values)),
              ...(exchange && { exchange: { saleId: exchange.saleId, items: exchange.items, reason: exchange.reason, method: refund > 0 ? refundMethod : null } }) });
            setRows([]); setPayments(START); setLater(null); setOff(null); setSold(id); setCustomer(null); setIdentify(false);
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
              {parts.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id} disabled={!p.quantity}>{p.name}, {money(p.priceCents)} ({p.quantity} em estoque{p.reserved > 0 && `, ${p.reserved} para ordens`})</option>)}</select>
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
          {off && <div className="stack tight"><div className="pay-row off-row"><div className="field"><label htmlFor="off">Desconto</label><input id="off" inputMode="decimal" autoFocus placeholder={off.percent ? '10' : '0,00'} value={off.value} onChange={(e) => setOff({ ...off, value: e.target.value })} /></div>
            <select aria-label="Desconto em" value={off.percent ? 'percent' : 'cents'} onChange={(e) => setOff({ value: '', percent: e.target.value === 'percent' })}><option value="cents">Em reais</option><option value="percent">Em %</option></select>
            <button type="button" className="icon-btn" aria-label="Tirar desconto" onClick={() => setOff(null)}><Trash2 aria-hidden /></button></div>
            {wrongOff && rows.length > 0 ? <p className="field-error" role="status">Confira o desconto. Ele precisa ser menor que a venda.</p> : discount > 0 && <p className="muted">{money(gross)} menos {money(discount)}.</p>}</div>}
          {!off && can('discount') && gross > 0 && <div><button type="button" className="btn quiet" onClick={() => setOff({ value: '', percent: false })}><Percent aria-hidden />Dar desconto</button></div>}
          <div className="split"><h3>Total</h3><strong className="total">{money(total)}</strong></div>
          {exchange && total > 0 && <dl className="sums"><div><dt>Crédito da troca</dt><dd>{money(credit)}</dd></div><div><dt>{refund ? 'Devolver ao cliente' : 'Falta pagar'}</dt><dd>{money(refund || due)}</dd></div></dl>}
          {refund > 0 && <div className="field half"><label htmlFor="refund-method">Devolver em</label><MethodSelect id="refund-method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as Method)} /></div>}
          {exchange && !due ? null : split || later ? <fieldset className="stack tight"><legend>{later ? 'Entrada, se houver' : 'Pagamento dividido'}</legend>{payments.map((p, i) => (
            <div className="pay-row" key={i}>
              <PayMethod id={`sale-method-${i}`} label={`Forma ${i + 1}`} value={p} cents={parseMoney(p.amount) ?? 0} onChange={(pay) => setPayment(i, pay)} only={METHODS.filter((m) => m === p.method || free.includes(m))} />
              <input aria-label={`Valor em ${METHOD_LABEL[p.method]}`} inputMode="decimal" placeholder="0,00" value={p.amount} onChange={(e) => setPayment(i, { amount: e.target.value })} />
              <button type="button" className="icon-btn" disabled={!split} aria-label={`Remover forma ${i + 1}`} onClick={() => setPayments((all) => all.filter((_, x) => x !== i))}><Trash2 aria-hidden /></button></div>))}
            {ready && missing !== 0 && (!later || missing < 0) && <p className="field-error" role="status">{missing > 0 ? 'Faltam' : 'Passam'} {money(Math.abs(missing))}</p>}</fieldset>
            : <div className="half"><PayMethod id="sale-method" label="Forma de pagamento" value={payments[0]!} cents={due} onChange={(pay) => setPayment(0, pay)} /></div>}
          {later && due > 0 && <fieldset className="stack tight"><legend>Parcelas da loja</legend>
            <div className="grid"><div className="field"><label htmlFor="later-count">Quantas parcelas</label><input id="later-count" type="number" min={1} max={MAX_SALE_INSTALLMENTS} required value={later.count} onChange={(e) => setLater({ ...later, count: e.target.value })} /></div>
              <div className="field"><label htmlFor="later-first">Primeiro vencimento</label><input id="later-first" type="date" min={day} required value={later.first} onChange={(e) => setLater({ ...later, first: e.target.value })} /></div></div>
            {plan.length > 0 && <ol className="plan">{plan.map((p, i) => <li key={i}><span>{i + 1}ª, {formatDate(p.due)}</span><strong>{money(p.amountCents)}</strong></li>)}</ol>}
            {ready && rest === 0 && <p className="field-error" role="status">A entrada já paga tudo. Diminua a entrada ou venda à vista.</p>}
            {!customer && !identify && <p className="field-error" role="status">Identifique o cliente abaixo para vender a prazo.</p>}</fieldset>}
          {ready && due > 0 && <div className="actions">{free.length > 0 && <button type="button" className="btn quiet" onClick={() => setPayments((all) => [...all, { method: free[0]!, installments: 1, amount: split && !later && missing > 0 ? centsToInput(missing) : '' }])}><Plus aria-hidden />{split || later ? 'Outra forma' : 'Dividir pagamento'}</button>}
            {can('credit') && <button type="button" className="btn quiet" onClick={() => { setLater(later ? null : { count: '2', first: addMonths(day, 1) }); if (!later) setIdentify(true); }}><CalendarClock aria-hidden />{later ? 'Receber tudo agora' : 'Vender a prazo'}</button>}</div>}
          {pix && <><PixBox code={pix} cents={pixCents!} /><p className="muted">Confira o recebimento no aplicativo do banco antes de registrar.</p></>}
          {customer || identify ? <fieldset className="stack tight"><legend>Cliente</legend><CustomerPicker askSource value={customer} error={error} onPick={(c) => { setCustomer(c); setIdentify(true); }} />
            {!later && <div><button type="button" className="btn quiet" onClick={() => { setCustomer(null); setIdentify(false); }}>Vender sem identificar</button></div>}</fieldset>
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

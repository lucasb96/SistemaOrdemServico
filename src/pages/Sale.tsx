import { Receipt as ReceiptIcon, MessageCircle, Search, ShoppingBag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { METHOD_LABEL, type Method, money, type Sale, type SaleDetail, type SaleList } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, formatDate, formatDateTime, osNumber, saleText, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Empty, Loading, MethodSelect, PageHead } from '../ui.tsx';

export const saleMethods = (s: Sale) => [...(s.creditCents ? ['Troca'] : []), ...s.payments.map((p) => (s.payments.length > 1 || s.creditCents ? `${METHOD_LABEL[p.method]} ${money(p.amountCents)}` : METHOD_LABEL[p.method]))].join(' e ');
export const saleItems = (s: Sale) => s.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.description}` : i.description)).join(', ');
/** O que a tela de venda recebe para fazer uma troca. */
export interface Exchange { saleId: number; items: { itemId: number; quantity: number; restock: boolean }[]; reason: string; valueCents: number; summary: string }

export const SaleRows = ({ sales }: { sales: Sale[] }) => (
  <ul className="list sales-list">{sales.map((s) => {
    const returned = s.items.some((i) => i.returned > 0);
    return <li key={s.id} className={s.voided ? 'voided' : undefined}><Link to={`/vendas/${s.id}`}><div><strong>Venda {osNumber(s.id)}{s.customerName && `, ${s.customerName}`}</strong><small>{saleItems(s)}</small>
      <small>{formatDateTime(s.createdAt)}, {saleMethods(s)}{s.voided ? ', cancelada' : returned && ', com devolução'}</small></div><strong className="num">{money(s.totalCents)}</strong></Link></li>;
  })}</ul>
);

export function SaleHistory() {
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const timer = setTimeout(() => setQ(term.trim()), 250); return () => clearTimeout(timer); }, [term]);
  const query = `/sales?q=${encodeURIComponent(q)}`;
  const { data, error, reload, setData } = useGet<SaleList>(query);
  const more = useAction();
  return (
    <>
      <PageHead title="Procurar venda" subtitle="Para reimprimir o recibo, conferir a garantia, trocar ou devolver."><Link className="btn" to="/vendas">Nova venda</Link></PageHead>
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar vendas" placeholder="Número, cliente, telefone ou produto" value={term} onChange={(e) => setTerm(e.target.value)} autoFocus /></div>
      {!data ? <Loading error={error} retry={reload} /> : data.sales.length ? <SaleRows sales={data.sales} /> : <Empty icon={<ShoppingBag />}><p>{q ? `Nenhuma venda encontrada para “${q}”.` : 'Nenhuma venda ainda.'}</p></Empty>}
      <Alert error={more.error} />
      {data?.hasMore && <div><button className="btn" disabled={more.busy} onClick={() => more.run(async () => { const next = await api<SaleList>('GET', `${query}&offset=${data.sales.length}`); setData({ ...next, sales: [...data.sales, ...next.sales] }); })}>Carregar mais</button></div>}
    </>
  );
}

export function SalePage() {
  const { id } = useParams();
  const { shop, can } = useSession();
  const { data: s, error, reload, setData } = useGet<SaleDetail>(`/sales/${id}`);
  const action = useAction();
  if (!s || String(s.id) !== id) return <Loading error={error} retry={reload} />;
  const returns = s.returns;
  const left = s.items.filter((i) => i.quantity > i.returned);
  const valid = s.warrantyUntil !== null && s.warrantyUntil >= today();
  return (
    <>
      <PageHead title={`Venda ${osNumber(s.id)}`} subtitle={`${formatDateTime(s.createdAt)}, por ${s.author}${s.voided ? '. Cancelada' : ''}`}>
        <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(s.customerPhone ?? '', saleText(shop, s))}><MessageCircle aria-hidden />Enviar recibo</a>
        <Link className="btn primary" to={`/vendas/${s.id}/recibo`}><ReceiptIcon aria-hidden />Imprimir recibo</Link>
      </PageHead>
      <div className="columns">
        <div className="stack">
          <section className="card stack"><h2>Produtos</h2>
            <table className="lines"><tbody>{s.items.map((i) => <tr key={i.id}><td>{i.description}<small>{[i.quantity > 1 && `${i.quantity} × ${money(i.unitCents)}`, i.returned > 0 && (i.returned === i.quantity ? 'Devolvido' : `${i.returned} de ${i.quantity} devolvidos`)].filter(Boolean).join(', ')}</small></td><td className="num">{money(i.quantity * i.unitCents)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Total</th><td className="num">{money(s.totalCents)}</td></tr></tfoot></table>
            <p className="muted">{saleMethods(s)}{s.exchangeOf && <>. Troca da <Link to={`/vendas/${s.exchangeOf}`}>venda {osNumber(s.exchangeOf)}</Link>, com crédito de {money(s.creditCents)}</>}</p>
            {s.note && <p>{s.note}</p>}
          </section>
          {returns.length > 0 && <section className="card stack"><h2>Devoluções</h2><ul className="team">{returns.map((r) => (
            <li key={r.id} className={r.voided ? 'voided' : undefined}><div><strong>{money(r.valueCents)}</strong><span className="block">{r.items.map((i) => `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.description}${i.restock ? '' : ' (com defeito)'}`).join(', ')}</span>
              {r.reason && <small>{r.reason}</small>}
              <small>{formatDateTime(r.createdAt)}, {r.author}{r.amountCents > 0 && `, ${money(r.amountCents)} em ${METHOD_LABEL[r.method!]}`}{r.voided && ', cancelada'}</small>
              {r.exchangeSaleId && <small>Trocado na <Link to={`/vendas/${r.exchangeSaleId}`}>venda {osNumber(r.exchangeSaleId)}</Link></small>}</div>
              {!r.voided && !r.exchangeSaleId && r.day === today() && can('refund') && <button className="btn" disabled={action.busy} onClick={() => { if (confirm('Cancelar esta devolução? Use só para corrigir um erro.')) void action.run(async () => setData(await api('POST', `/sales/${s.id}/returns/${r.id}/void`)), 'Devolução cancelada'); }}>Cancelar</button>}</li>
          ))}</ul></section>}
          {!s.voided && left.length > 0 && (can('refund') ? <ReturnForm key={returns.length} sale={s} onDone={setData} /> : <p className="muted">Trocas e devoluções são feitas por quem tem essa permissão.</p>)}
        </div>
        <div className="stack">
          <section className="card stack"><h2>Cliente</h2>{s.customerId ? <p><Link to={`/clientes/${s.customerId}`}><strong>{s.customerName}</strong></Link><br />{s.customerPhone}</p> : <p className="muted">Não identificado. O recibo pode ser enviado a qualquer contato do WhatsApp.</p>}</section>
          <section className="card stack"><h2>Garantia</h2><p className={s.warrantyUntil && !valid ? 'late' : undefined}>{s.warrantyUntil ? `${valid ? 'Válida até' : 'Venceu em'} ${formatDate(s.warrantyUntil)}` : 'Esta venda não tem garantia registrada.'}</p></section>
          {!s.voided && s.day === today() && !s.items.some((i) => i.returned) && can('refund') && <div><button className="btn danger" disabled={action.busy} onClick={() => {
            if (confirm(`Cancelar a venda de ${money(s.totalCents)}? Os produtos voltam ao estoque${s.creditCents ? ' e a troca é desfeita' : ''}.`)) void action.run(async () => { await api('POST', `/sales/${s.id}/void`); await reload(); }, 'Venda cancelada');
          }}>Cancelar venda</button></div>}
          <Alert error={action.error} />
        </div>
      </div>
    </>
  );
}

interface Line { quantity: string; restock: boolean }
function ReturnForm({ sale, onDone }: { sale: SaleDetail; onDone: (s: SaleDetail) => void }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Record<number, Line>>({});
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<Method>(sale.payments[0]?.method ?? 'cash');
  const left = sale.items.filter((i) => i.quantity > i.returned);
  const chosen = left.map((i) => ({ item: i, quantity: Number(lines[i.id]?.quantity || 0), restock: lines[i.id]?.restock ?? true })).filter((x) => x.quantity > 0);
  const wrong = left.some((i) => { const q = lines[i.id]?.quantity; return !!q && (!/^\d+$/.test(q) || Number(q) > i.quantity - i.returned); });
  const value = chosen.reduce((n, x) => n + x.quantity * x.item.unitCents, 0);
  const items = chosen.map((x) => ({ itemId: x.item.id, quantity: x.quantity, restock: x.restock }));
  const set = (id: number, patch: Partial<Line>) => setLines((all) => ({ ...all, [id]: { ...(all[id] ?? { quantity: '', restock: true }), ...patch } }));
  if (!open) return <div><button className="btn" onClick={() => { setOpen(true); if (left.length === 1 && left[0]!.quantity - left[0]!.returned === 1) set(left[0]!.id, { quantity: '1' }); }}>Trocar ou devolver</button></div>;
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void run(async () => onDone(await api('POST', `/sales/${sale.id}/returns`, { items, reason, method })), `Devolução de ${money(value)} registrada`); }}>
      <h2>Trocar ou devolver</h2>
      <ul className="team">{left.map((i) => { const max = i.quantity - i.returned; return (
        <li key={i.id}><div><strong>{i.description}</strong><small>{money(i.unitCents)} cada, {max} {max === 1 ? 'pode voltar' : 'podem voltar'}</small></div>
          <div className="field"><label htmlFor={`q${i.id}`}>Quantos voltam</label><input id={`q${i.id}`} className="short" inputMode="numeric" placeholder="0" value={lines[i.id]?.quantity ?? ''} onChange={(e) => set(i.id, { quantity: e.target.value })} /></div>
          {i.partId !== null && <div className="field"><label htmlFor={`r${i.id}`}>Destino</label><select id={`r${i.id}`} value={lines[i.id]?.restock === false ? 'loss' : 'stock'} onChange={(e) => set(i.id, { restock: e.target.value === 'stock' })}><option value="stock">Volta ao estoque</option><option value="loss">Com defeito, não volta</option></select></div>}</li>); })}</ul>
      {wrong && <p className="field-error">Confira as quantidades.</p>}
      <div className="field"><label htmlFor="reason">Motivo</label><input id="reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Defeito, modelo errado, desistência" /></div>
      <div className="split"><h3>Valor</h3><strong className="total">{money(value)}</strong></div>
      <Alert error={error} />
      <div className="next"><p>Levar outro produto usa este valor como crédito.</p><button type="button" className="btn primary" disabled={busy || !value || wrong}
        onClick={() => void navigate('/vendas', { state: { exchange: { saleId: sale.id, items, reason, valueCents: value, summary: chosen.map((x) => x.item.description).join(', ') } satisfies Exchange } })}>Trocar por outro produto</button></div>
      <div className="next"><div className="field"><label htmlFor="refund-method">Devolver o dinheiro em</label><MethodSelect id="refund-method" value={method} onChange={(e) => setMethod(e.target.value as Method)} /></div>
        <button className="btn" disabled={busy || !value || wrong}>Devolver {money(value)}</button></div>
      <div><button type="button" className="btn quiet" onClick={() => setOpen(false)}>Fechar</button></div>
    </form>
  );
}

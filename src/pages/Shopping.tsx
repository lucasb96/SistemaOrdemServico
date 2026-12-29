import { Copy, MessageCircle, ShoppingCart, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { money, type Part, type ShoppingItem, type ShoppingList } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, osNumber, toast, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Empty, Loading, PageHead } from '../ui.tsx';

const keyOf = (i: ShoppingItem) => (i.partId ? `p${i.partId}` : `o${i.orderId}`);
const NONE = 'Sem fornecedor';

export function Shopping() {
  const { data, error, reload, setData } = useGet<ShoppingList>('/shopping');
  const parts = useGet<Part[]>('/parts');
  const { can } = useSession();
  const { busy, error: actionError, run } = useAction();
  const [extra, setExtra] = useState<ShoppingItem[]>([]);
  if (!data) return <><PageHead title="Lista de compras" /><Loading error={error} retry={reload} /></>;
  const toBuy = [...data.items.filter((i) => i.suggested > 0), ...extra.filter((e) => !data.items.some((i) => i.suggested > 0 && keyOf(i) === keyOf(e)))];
  const ordered = data.items.filter((i) => i.orderedAt);
  const groups = [...Map.groupBy(toBuy, (i) => i.supplier.trim() || NONE)].sort(([a], [b]) => (a === NONE ? 1 : b === NONE ? -1 : a.localeCompare(b)));
  const mark = (body: object, message: string) => run(async () => { setData(await api('POST', '/shopping/ordered', body)); setExtra([]); }, message);
  return (
    <>
      <PageHead title="Lista de compras" subtitle="Peças acabando e peças que as ordens aprovadas esperam.">
        <select className="from-stock" aria-label="Acrescentar outra peça" value="" onChange={(e) => {
          const p = parts.data?.find((x) => x.id === Number(e.target.value));
          if (p) setExtra((all) => [...all, { partId: p.id, orderId: null, name: p.name, sku: p.sku, supplier: p.supplier, stock: p.quantity, suggested: 1, costCents: p.costCents, orders: [], orderedAt: null, orderedQuantity: 0 }]);
        }}><option value="">Acrescentar peça…</option>{parts.data?.filter((p) => p.active && !toBuy.some((i) => i.partId === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.quantity} em estoque)</option>)}</select></PageHead>
      {!toBuy.length && !ordered.length && <Empty icon={<ShoppingCart />}><p>Nada para comprar agora. As peças entram aqui quando chegam à quantidade de aviso ou quando uma ordem aprovada precisa delas.</p></Empty>}
      {groups.map(([name, items]) => <Supplier key={`${name}-${items.map(keyOf).join()}`} name={name} items={items} phone={data.suppliers.find((s) => s.name.toLowerCase() === name.toLowerCase())?.phone ?? ''} busy={busy} editable={can('stock')} onOrdered={mark} onSaved={setData} />)}
      <Alert error={actionError} />
      {ordered.length > 0 && <section className="card stack"><h2>Já pedidas</h2><p className="muted">Saem daqui quando a entrada é registrada em Peças, ou quando a ordem deixa de aguardar a peça.</p>
        <ul className="team">{ordered.map((i) => <li key={keyOf(i)}><div><strong>{i.orderedQuantity} × {i.name}</strong><small>{[i.supplier, `pedida ${ago(i.orderedAt!)}`].filter(Boolean).join(', ')}</small><For orders={i.orders} /></div>
          {can('stock') && <button className="btn" disabled={busy} aria-label={`Desfazer o pedido de ${i.name}`} onClick={() => void mark(i.partId ? { parts: [{ id: i.partId, quantity: 0 }] } : { orders: [{ id: i.orderId, ordered: false }] }, 'Voltou para a lista')}><Undo2 aria-hidden />Não foi pedida</button>}</li>)}</ul></section>}
    </>
  );
}

const For = ({ orders }: { orders: number[] }) => (orders.length ? <small>Para {orders.length === 1 ? 'a ordem' : 'as ordens'} {orders.map((id, i) => <span key={id}>{i > 0 && ', '}<Link to={`/ordens/${id}`}>{osNumber(id)}</Link></span>)}</small> : null);

interface SupplierProps { name: string; items: ShoppingItem[]; phone: string; busy: boolean; editable: boolean; onOrdered: (body: object, message: string) => Promise<boolean>; onSaved: (data: ShoppingList) => void }
function Supplier({ name, items, phone, busy, editable, onOrdered, onSaved }: SupplierProps) {
  const { shop } = useSession();
  const contact = useAction();
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [keyOf(i), String(i.suggested)])));
  const [number, setNumber] = useState(phone);
  const chosen = items.map((item) => ({ item, quantity: Number(quantities[keyOf(item)] || 0) })).filter((x) => x.quantity > 0);
  const valid = items.every((i) => /^\d{0,5}$/.test(quantities[keyOf(i)] ?? '')) && chosen.length > 0;
  const lines = chosen.map(({ item, quantity }) => `- ${quantity} × ${item.name}`).join('\n');
  const message = `Olá! Aqui é da ${shop.name}. Vocês têm estas peças? Pode me passar o preço e o prazo?\n\n${lines}`;
  const cost = chosen.reduce((n, x) => n + x.quantity * x.item.costCents, 0);
  return (
    <section className="card stack"><div className="split"><h2>{name}</h2>{cost > 0 && <span className="muted">Cerca de {money(cost)}, pelo último custo</span>}</div>
      {name === NONE && <p className="muted">Informe o fornecedor no cadastro da peça para separar a lista. Ao importar uma nota, isso é feito sozinho.</p>}
      <ul className="team">{items.map((i) => <li key={keyOf(i)}><div><strong>{i.name}</strong><small>{[i.sku, i.stock !== null ? `${i.stock} em estoque` : 'fora do estoque', i.orderedQuantity > 0 && `${i.orderedQuantity} já pedidas`].filter(Boolean).join(', ')}</small><For orders={i.orders} /></div>
        <div className="field"><label htmlFor={`q-${keyOf(i)}`} className="sr-only">Quantidade de {i.name}</label><input id={`q-${keyOf(i)}`} className="short" inputMode="numeric" value={quantities[keyOf(i)] ?? ''} onChange={(e) => setQuantities((all) => ({ ...all, [keyOf(i)]: e.target.value }))} /></div></li>)}</ul>
      <p className="muted">Use 0 para deixar uma peça para depois.</p>
      {name !== NONE && editable && <form className="actions" onSubmit={(e) => { e.preventDefault(); void contact.run(async () => onSaved(await api('PUT', '/suppliers', { name, phone: number })), 'Telefone salvo'); }}>
        <div className="field"><label htmlFor={`tel-${name}`}>WhatsApp do fornecedor</label><input id={`tel-${name}`} type="tel" maxLength={30} value={number} onChange={(e) => setNumber(e.target.value)} /></div>
        {number.trim() !== phone && <button className="btn end" disabled={contact.busy}>Salvar telefone</button>}</form>}
      <Alert error={contact.error} />
      <div className="actions">
        <a className={valid ? 'btn primary' : 'btn'} aria-disabled={!valid} target="_blank" rel="noreferrer" href={valid ? whatsappUrl(number, message) : undefined}><MessageCircle aria-hidden />Pedir no WhatsApp</a>
        <button className="btn" disabled={!valid} onClick={async () => { try { await navigator.clipboard.writeText(message); toast('Lista copiada'); } catch { prompt('Copie a lista:', message); } }}><Copy aria-hidden />Copiar lista</button>
        {editable && <button className="btn" disabled={busy || !valid} onClick={() => void onOrdered({ parts: chosen.filter((x) => x.item.partId).map((x) => ({ id: x.item.partId, quantity: x.quantity })), orders: chosen.filter((x) => x.item.orderId).map((x) => ({ id: x.item.orderId, ordered: true })) }, 'Marcadas como pedidas')}>Marcar como pedidas</button>}
      </div>
    </section>
  );
}

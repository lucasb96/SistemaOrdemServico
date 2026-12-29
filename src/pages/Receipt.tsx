import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { dueCents, METHOD_LABEL, methodText, money, type OrderDetail, type SaleDetail, orderTotal, signedCents, type UsedDetail } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { deviceName, formatDate, formatDateTime, osNumber, useGet } from '../lib.ts';
import { Loading } from '../ui.tsx';

const SIZES = { '80': 'Bobina de 80 mm', '58': 'Bobina de 58 mm', folha: 'Folha A4' } as const;
type Size = keyof typeof SIZES;
const STORED = 'bancada-recibo';
type Row = [label: string, value: string, note?: string];
interface Content { title: string; date: string; back: string; customer?: string | null; rows: Row[]; total: Row; after: Row[]; notes: string[]; /** Texto sob a linha de assinatura. */ sign?: string }

/** Mesmo recibo para a bobina da impressora térmica e para a folha comum. */
function ReceiptPage({ title, date, back, customer, rows, total, after, notes, sign }: Content) {
  const { shop } = useSession();
  const [size, setSize] = useState<Size>(() => { const s = localStorage.getItem(STORED); return s && s in SIZES ? s as Size : '80'; });
  // A bobina não tem altura fixa e o CSS não aceita "auto" junto da largura, então a página recebe a altura do recibo.
  const paper = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(200);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => { if (paper.current) setHeight(Math.ceil((paper.current.offsetHeight / 96) * 25.4) + 4); });
    observer.observe(paper.current!);
    return () => observer.disconnect();
  }, []);
  const Line = ([label, value, note]: Row, i: number) => <tr key={i}><td>{label}{note && <small>{note}</small>}</td><td className="num">{value}</td></tr>;
  return (
    <div className="label-page">
      <style>{size === 'folha' ? '@page { size: A4; margin: 15mm; }' : `@page { size: ${size}mm ${Math.max(height, Number(size) + 1)}mm; margin: 0; }`}</style>
      <div className="stack no-print">
        <div className="actions"><Link className="btn" to={back}>Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
        <div className="field half"><label htmlFor="size">Tamanho</label><select id="size" value={size} onChange={(e) => { setSize(e.target.value as Size); localStorage.setItem(STORED, e.target.value); }}>
          {Object.entries(SIZES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      </div>
      <article ref={paper} className={`receipt receipt-${size}`}>
        <header><h1>{shop.name}</h1>{shop.address && <p>{shop.address}</p>}{shop.phone && <p>{shop.phone}</p>}</header>
        <div><h2>{title}</h2><p>{date}</p>{customer && <p>{customer}</p>}</div>
        <table className="lines"><tbody>{rows.map(Line)}</tbody><tfoot><tr><th scope="row">{total[0]}</th><td className="num">{total[1]}</td></tr></tfoot></table>
        {after.length > 0 && <table><tbody>{after.map(Line)}</tbody></table>}
        {notes.map((n) => <p key={n}>{n}</p>)}
        {sign && <p className="receipt-sign">{sign}</p>}
        <footer>Este recibo não é documento fiscal.</footer>
      </article>
    </div>
  );
}

export function SaleReceipt() {
  const { id } = useParams();
  const { data: s, error, reload } = useGet<SaleDetail>(`/sales/${id}`);
  if (!s) return <Loading error={error} retry={reload} />;
  const returns = s.returns.filter((r) => !r.voided);
  return <ReceiptPage title={`Venda ${osNumber(s.id)}`} date={formatDateTime(s.createdAt)} back={`/vendas/${s.id}`} customer={s.customerName}
    rows={[...s.items.map((i) => [i.description, money(i.quantity * i.unitCents), i.quantity > 1 ? `${i.quantity} × ${money(i.unitCents)}` : undefined] as Row), ...(s.discountCents ? [['Desconto', `− ${money(s.discountCents)}`] as Row] : [])]} total={['Total', money(s.totalCents)]}
    after={[...(s.creditCents ? [[`Troca da venda ${osNumber(s.exchangeOf ?? 0)}`, money(s.creditCents)] as Row] : []), ...s.payments.map((p): Row => [methodText(p), money(p.amountCents)]),
      ...s.installments.map((i): Row => [`Parcela ${i.number} de ${s.installments.length}`, money(i.amountCents), i.paidCents >= i.amountCents ? 'Paga' : `Vence em ${formatDate(i.due)}${i.paidCents ? `, faltam ${money(i.amountCents - i.paidCents)}` : ''}`]),
      ...(s.owedCents && s.owedCents < s.totalCents ? [['Falta pagar', money(s.owedCents)] as Row] : []),
      ...returns.map((r): Row => [`Devolvido em ${formatDate(r.day)}`, `− ${money(r.valueCents)}`])]}
    notes={[s.voided ? 'VENDA CANCELADA' : '', s.warrantyUntil ? `Garantia até ${formatDate(s.warrantyUntil)}, com este recibo.` : ''].filter(Boolean)} sign={s.owedCents > 0 && !s.voided ? `Reconheço a dívida das parcelas acima. ${s.customerName}` : ''} />;
}

export function PaymentReceipt() {
  const { id, pagamento } = useParams();
  const { data: o, error, reload } = useGet<OrderDetail>(`/orders/${id}`);
  if (!o) return <Loading error={error} retry={reload} />;
  const p = o.payments.find((x) => x.id === Number(pagamento));
  if (!p) return <div className="empty"><p>Pagamento não encontrado.</p><Link className="btn" to={`/ordens/${id}`}>Voltar para a ordem</Link></div>;
  const due = dueCents(o, orderTotal(o));
  const paid = o.payments.filter((x) => x.id <= p.id).reduce((n, x) => n + signedCents(x), 0);
  return <ReceiptPage title={`${p.kind === 'refund' ? 'Devolução' : 'Pagamento'} da ordem ${osNumber(o.id)}`} date={formatDateTime(p.createdAt)} back={`/ordens/${o.id}`} customer={o.customer.name}
    rows={[[`${o.deviceType} ${deviceName(o)}`, '', o.serial ? `Série ${o.serial}` : undefined]]} total={[p.kind === 'refund' ? 'Devolvido' : 'Recebido', money(p.amountCents)]}
    after={[['Forma', methodText(p)], ['Total da ordem', money(due)], ['Pago até aqui', money(paid)], ...(due > paid ? [['Falta', money(due - paid)] as Row] : [])]}
    notes={[p.voided ? 'LANÇAMENTO ESTORNADO' : '', o.warrantyUntil ? `Garantia até ${formatDate(o.warrantyUntil)}.` : ''].filter(Boolean)} />;
}

/** Declaração de quem vende o aparelho para a loja, para assinar. */
export function UsedReceipt() {
  const { id } = useParams();
  const { shop } = useSession();
  const { data: d, error, reload } = useGet<UsedDetail>(`/used/${id}`);
  if (!d) return <Loading error={error} retry={reload} />;
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to={`/usados/${d.id}`}>Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <header className="split"><div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div><div className="num"><h1>Compra de usado {osNumber(d.id)}</h1><p>{formatDate(d.day)}</p></div></header>
      <dl>{([['Vendedor', d.seller.name], ['CPF ou CNPJ', d.seller.document], ['Telefone', d.seller.phone], ['Aparelho', [d.deviceType, d.brand, d.model].filter(Boolean).join(' ')], ['Série ou IMEI', d.serial], ['Estado', d.condition], ['Acessórios', d.accessories],
        ['Valor pago', `${money(d.buyCents)}${d.method ? `, ${METHOD_LABEL[d.method]}` : ''}`]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>Declaro que sou o dono do aparelho descrito acima, que ele tem origem lícita e está livre de dívidas e bloqueios, e que recebi o valor indicado. Declaro também que retirei minhas contas e meus dados e que entrego o aparelho em definitivo à loja.</p>
      <div className="signatures"><span>{d.seller.name}</span><span>{shop.name}</span></div>
    </div>
  );
}

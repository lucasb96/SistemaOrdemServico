import { Building2, MessageCircle, Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { type CompanyAccount, type CompanyInvoice, type CompanyInvoiceDetail, type CompanyList, methodText, money } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, api, centsToInput, formatDate, formatDateTime, formValues, invoiceMessage, invoicePix, osNumber, parseMoney, readMoney, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { PixBox, Qr } from '../Qr.tsx';
import { Alert, Empty, Field, Loading, PageHead, Tag } from '../ui.tsx';
import { CASH, PayMethod } from './PayMethod.tsx';

const plural = (n: number) => `${n} ${n === 1 ? 'ordem' : 'ordens'}`;
const addDays = (day: string, days: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

export function InvoiceWhatsApp({ invoice, label, primary, onSent }: { invoice: CompanyInvoice; label: string; primary?: boolean; onSent: () => unknown }) {
  const { shop } = useSession();
  return <a className={primary ? 'btn primary' : 'btn'} target="_blank" rel="noreferrer" aria-label={`${label}: ${invoice.customerName}, no WhatsApp`} href={whatsappUrl(invoice.customerPhone, invoiceMessage(shop, invoice))}
    onClick={() => void api('POST', `/company-invoices/${invoice.id}/notices`).then(onSent, () => undefined)}><MessageCircle aria-hidden />{label}</a>;
}

export function Companies() {
  const [until, setUntil] = useState(today);
  const { data, error, reload } = useGet<CompanyList>(`/companies?until=${until}`);
  const open = data?.invoices.filter((f) => f.openCents > 0) ?? [];
  const paid = data?.invoices.filter((f) => !f.openCents) ?? [];
  return (
    <>
      <PageHead title="Empresas" subtitle="Clientes que mandam vários aparelhos e pagam tudo em uma fatura."><div className="field"><label htmlFor="until">Ordens entregues até</label><input id="until" type="date" max={today()} value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} /></div></PageHead>
      {!data ? <Loading error={error} retry={reload} /> : !data.accounts.length && !data.invoices.length ? <Empty icon={<Building2 />}><p>Nenhuma empresa ainda. Abra o cadastro do cliente e ligue a cobrança por fatura.</p><Link className="btn" to="/clientes">Ver clientes</Link></Empty> : <>
        {data.accounts.map((a) => <Account key={`${a.customerId}-${a.openCents}-${until}`} account={a} until={until} />)}
        {open.length > 0 && <Invoices title="Faturas em aberto" list={open} onSent={reload} />}
        {paid.length > 0 && <Invoices title="Faturas pagas" list={paid} onSent={reload} />}</>}
    </>
  );
}

function Account({ account: a, until }: { account: CompanyAccount; until: string }) {
  const { can } = useSession();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const running = a.running > 0 && `${plural(a.running)} em andamento`;
  return (
    <section className="card stack"><div className="split"><div><h2><Link className="plain" to={`/clientes/${a.customerId}`}><strong>{a.name}</strong></Link></h2><small>{[a.phone, `vence em ${a.billingDays} dias`, running].filter(Boolean).join(', ')}</small></div><strong className="total">{money(a.openCents)}</strong></div>
      {!a.orders.length ? <p className="muted">Nada para faturar até {formatDate(until)}.</p> : <>
        <details><summary>{plural(a.orders.length)} para faturar</summary><ul className="team">{a.orders.map((o) => <li key={o.id}><Link className="plain" to={`/ordens/${o.id}`}><Tag id={o.id} /></Link><div>{o.device}<small>Entregue em {formatDate(o.deliveredAt)}</small></div><strong>{money(o.openCents)}</strong></li>)}</ul></details>
        {can('credit') && <form className="actions" onSubmit={(e) => { e.preventDefault(); const { due } = formValues(e.currentTarget); void run(async () => { const { id } = await api<{ id: number }>('POST', `/companies/${a.customerId}/invoices`, { until, due, totalCents: a.openCents }); void navigate(`/faturas/${id}`); }, 'Fatura fechada'); }}>
          <Field label="Vencimento" name="due" type="date" min={today()} required defaultValue={addDays(today(), a.billingDays)} error={error} /><button className="btn primary end" disabled={busy}>Fechar fatura de {money(a.openCents)}</button></form>}</>}
      <Alert error={error} />
    </section>
  );
}

const Invoices = ({ title, list, onSent }: { title: string; list: CompanyInvoice[]; onSent: () => unknown }) => (
  <section className="card stack"><div className="split"><h2>{title}</h2><strong className="total">{money(list.reduce((n, f) => n + (f.openCents || f.totalCents), 0))}</strong></div>
    <ul className="team">{list.map((f) => { const late = f.openCents > 0 && f.due < today(); return (
      <li key={f.id}><div><Link className="plain" to={`/faturas/${f.id}`}><strong>Fatura {osNumber(f.id)}, {f.customerName}</strong></Link><small className={late ? 'late' : undefined}>{plural(f.count)}, {late ? 'venceu' : f.openCents ? 'vence' : 'vencimento'} em {formatDate(f.due)}</small>{f.openCents > 0 && <small>{f.notifiedAt ? `Enviada ${ago(f.notifiedAt)}` : 'Ainda não enviada'}</small>}</div>
        <strong>{money(f.openCents || f.totalCents)}</strong>{f.openCents > 0 && <InvoiceWhatsApp invoice={f} label={f.notifiedAt ? 'Cobrar' : 'Enviar'} onSent={onSent} />}<Link className="btn" to={`/faturas/${f.id}`} aria-label={`Abrir fatura ${osNumber(f.id)}`}>Abrir</Link></li>); })}</ul></section>
);

const OrderLines = ({ invoice: f }: { invoice: CompanyInvoiceDetail }) => (
  <table className="lines"><tbody>{f.orders.map((o) => <tr key={o.id}><td><Link className="plain" to={`/ordens/${o.id}`}><strong>Ordem {osNumber(o.id)}</strong></Link>, {o.device}<small>{[o.serial && `Série ${o.serial}`, o.reportedIssue, `entregue em ${formatDate(o.deliveredAt)}`].filter(Boolean).join(', ')}</small></td><td className="num">{money(o.totalCents)}</td></tr>)}
    {f.orders.reduce((n, o) => n + o.totalCents, 0) > f.totalCents && <tr><td>Já pago nas ordens antes da fatura</td><td className="num">− {money(f.orders.reduce((n, o) => n + o.totalCents, 0) - f.totalCents)}</td></tr>}</tbody>
    <tfoot><tr><th scope="row">Total da fatura</th><td className="num">{money(f.totalCents)}</td></tr></tfoot></table>
);

export function InvoicePage() {
  const { id } = useParams();
  const { shop, can } = useSession();
  const { data: f, error: failed, reload, setData } = useGet<CompanyInvoiceDetail>(`/company-invoices/${id}`);
  const { busy, error, run } = useAction();
  const [pay, setPay] = useState({ ...CASH, method: 'pix' as (typeof CASH)['method'] });
  const [typed, setTyped] = useState<string | null>(null);
  if (!f || String(f.id) !== id) return <Loading error={failed} retry={reload} />;
  const pix = f.voided ? null : invoicePix(shop, f);
  const late = f.openCents > 0 && f.due < today();
  return (
    <>
      <PageHead title={`Fatura ${osNumber(f.id)}`} subtitle={<><Link to={`/clientes/${f.customerId}`}>{f.customerName}</Link>, fechada em {formatDate(f.createdAt)} por {f.author}</>}>
        <Link className="btn" to="/empresas">Empresas</Link>{!f.voided && f.openCents > 0 && <InvoiceWhatsApp invoice={f} label="Enviar no WhatsApp" onSent={reload} />}<Link className="btn primary" to={`/faturas/${f.id}/imprimir`}><Printer aria-hidden />Imprimir</Link></PageHead>
      {f.voided && <p className="note">Esta fatura foi cancelada. As ordens voltaram para a próxima.</p>}
      <div className="columns"><div className="stack">
        {!f.voided && <section className="card stack"><h2>Ordens</h2><OrderLines invoice={f} /></section>}
        {f.payments.length > 0 && <section className="card stack"><h2>Pagamentos</h2><ul className="team">{f.payments.map((p) => <li key={p.at}><div><strong>{money(p.amountCents)}</strong><small>{methodText(p)}, {formatDateTime(p.at)}, {p.author}</small></div>
          {p.day === today() && can('refund') && <button className="btn" disabled={busy} aria-label={`Estornar ${money(p.amountCents)}`} onClick={() => { if (confirm('Estornar este pagamento? Use só para corrigir um erro.')) void run(async () => setData(await api('POST', `/company-invoices/${f.id}/payments/void`, { at: p.at })), 'Pagamento estornado'); }}>Estornar</button>}</li>)}</ul></section>}
      </div><div className="stack">
        {!f.voided && <section className="card stack"><h2>{f.openCents ? 'Falta receber' : 'Fatura paga'}</h2>
          {f.openCents > 0 && <><strong className={late ? 'goal-value late' : 'goal-value'}>{money(f.openCents)}</strong><p className={late ? 'late' : 'muted'}>{late ? 'Venceu' : 'Vence'} em {formatDate(f.due)}</p>
            <form className="stack" onSubmit={(e) => { e.preventDefault(); const values = formValues(e.currentTarget); void run(async () => { setData(await api('POST', `/company-invoices/${f.id}/payments`, { ...pay, amountCents: readMoney(values, 'amountCents') })); setTyped(null); }, 'Pagamento registrado'); }}>
              <Field label="Valor em reais" name="amountCents" inputMode="decimal" required value={typed ?? centsToInput(f.openCents)} onChange={(e) => setTyped(e.target.value)} hint="Se for menor, quita primeiro as ordens mais antigas" error={error} />
              <PayMethod id="invoice-method" value={pay} cents={parseMoney(typed ?? '') ?? f.openCents} onChange={setPay} />
              <button className="btn primary" disabled={busy}>Registrar pagamento</button></form>
            {can('credit') && <form className="actions" key={f.due} onSubmit={(e) => { e.preventDefault(); const { due } = formValues(e.currentTarget); void run(async () => setData(await api('PUT', `/company-invoices/${f.id}`, { due })), 'Vencimento alterado'); }}>
              <Field label="Vencimento" name="due" type="date" required defaultValue={f.due} /><button className="btn end" disabled={busy}>Mudar data</button></form>}</>}
          <Alert error={error} />
          {can('credit') && !f.payments.length && <div><button className="btn quiet danger" disabled={busy} onClick={() => { if (confirm('Cancelar esta fatura? As ordens ficam livres para entrar em outra.')) void run(async () => { await api('POST', `/company-invoices/${f.id}/void`); await reload(); }, 'Fatura cancelada'); }}>Cancelar fatura</button></div>}
        </section>}
        {pix && <section className="card stack"><h2>Pix</h2><PixBox code={pix} cents={f.openCents} /></section>}
      </div></div>
    </>
  );
}

export function InvoicePrint() {
  const { id } = useParams();
  const { shop } = useSession();
  const { data: f, error, reload } = useGet<CompanyInvoiceDetail>(`/company-invoices/${id}`);
  if (!f) return <Loading error={error} retry={reload} />;
  const pix = f.voided ? null : invoicePix(shop, f);
  return (
    <div className="sheet">
      <div className="actions no-print"><Link className="btn" to={`/faturas/${f.id}`}>Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar em PDF</button></div>
      <header className="split"><div><h1>{shop.name}</h1><p>{[shop.address, shop.phone].filter(Boolean).join(', ')}</p></div><div className="num"><h1>Fatura {osNumber(f.id)}</h1><p>Vence em {formatDate(f.due)}</p></div></header>
      <dl><div><dt>Cliente</dt><dd>{f.customerName}</dd></div>{f.document && <div><dt>CPF ou CNPJ</dt><dd>{f.document}</dd></div>}<div><dt>Telefone</dt><dd>{f.customerPhone}</dd></div><div><dt>Ordens entregues até</dt><dd>{formatDate(f.until)}</dd></div></dl>
      {f.voided && <p><strong>FATURA CANCELADA</strong></p>}
      <OrderLines invoice={f} />
      {f.openCents < f.totalCents && <p>Recebido: {money(f.totalCents - f.openCents)}. Falta: {money(f.openCents)}.</p>}
      {pix && <div className="pix pix-print"><Qr text={pix} label={`QR Code Pix de ${money(f.openCents)}`} /><div className="stack tight"><p>Pague {money(f.openCents)} com Pix. Aponte a câmera do aplicativo do banco ou use o copia e cola:</p><p className="terms wrap">{pix}</p></div></div>}
      <p className="terms">Esta fatura não é documento fiscal.</p>
    </div>
  );
}

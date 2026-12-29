import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link } from 'react-router';
import { type CashDay, cashTotals, countsAsCost, EXPENSE_KINDS, EXPENSE_LABEL, MANUAL_EXPENSE_KINDS, type Method, METHOD_LABEL, METHODS, methodText, money, type Report, reportTotals } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, downloadSheet, formatDate, formatDateTime, formValues, osNumber, readMoney, today, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading, PageHead } from '../ui.tsx';
import { GoalCard } from './Goals.tsx';
import { saleMethods } from './Sale.tsx';

export function AdminOnly({ children }: { children: ReactNode }) {
  return useSession().user.role === 'admin' ? children : <div className="empty"><p>Só administradores podem ver esta página.</p></div>;
}
export const Cash = () => (useSession().can('cash') ? <CashPage /> : <div className="empty"><p>Seu acesso não inclui o caixa.</p></div>);
export const Reports = () => <AdminOnly><ReportsPage /></AdminOnly>;

function Export({ from, to }: { from: string; to: string }) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);
  return <><button className="btn end" disabled={busy} onClick={() => { setDone(false); void run(async () => { await downloadSheet(from, to); setDone(true); }); }}><Download aria-hidden />Exportar para Excel</button><span className="muted end" role="status">{done && 'Salva na pasta Downloads'}</span><Alert error={error} /></>;
}

function CashPage() {
  const [day, setDay] = useState(today);
  const admin = useSession().user.role === 'admin';
  const { data, error, reload, setData } = useGet<CashDay>(`/admin/cash/${day}`);
  const sum = (method?: Method) => cashTotals(data!, method);
  return (
    <>
      <PageHead title="Caixa" subtitle="O que entrou e saiu no dia, e o fechamento da gaveta."><div className="field"><label htmlFor="day">Dia</label><input id="day" type="date" max={today()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></div>{admin && <Export from={day} to={day} />}</PageHead>
      {!data || data.day !== day ? <Loading error={error} retry={reload} /> : <div className="columns">
        <div className="stack"><section className="card stack"><h2>Recebido em {formatDate(day)}</h2>
          {data.payments.length + data.sales.length + data.returns.length + data.receipts.length ? <table className="lines"><tbody>{data.payments.map((p) => (
            <tr key={p.id} className={p.voided ? 'voided' : undefined}><td><Link to={`/ordens/${p.orderId}`}>Ordem {osNumber(p.orderId)}</Link><small>{p.kind === 'refund' && 'Devolução, '}{methodText(p)}, {formatDateTime(p.createdAt)}, {p.author}{p.voided && ', estornado'}</small></td>
              <td className="num">{money(p.kind === 'refund' ? -p.amountCents : p.amountCents)}</td></tr>
          ))}{data.sales.map((s) => (
            <tr key={`v${s.id}`} className={s.voided ? 'voided' : undefined}><td><Link to={`/vendas/${s.id}`}>Venda {osNumber(s.id)}</Link><small>{s.items.map((i) => i.description).join(', ')}</small><small>{saleMethods(s)}, {formatDateTime(s.createdAt)}, {s.author}{s.voided && ', cancelada'}</small></td><td className="num">{money(s.payments.reduce((n, p) => n + p.amountCents, 0))}</td></tr>
          ))}{data.receipts.map((r) => (
            <tr key={`p${r.id}`} className={r.voided ? 'voided' : undefined}><td><Link to={`/vendas/${r.saleId}`}>Parcela {r.number} da venda {osNumber(r.saleId)}</Link><small>{r.customerName}</small><small>{methodText(r)}, {formatDateTime(r.createdAt)}, {r.author}{r.voided && ', estornada'}</small></td><td className="num">{money(r.amountCents)}</td></tr>
          ))}{data.returns.filter((x) => x.amountCents > 0).map((x) => (
            <tr key={`d${x.id}`} className={x.voided ? 'voided' : undefined}><td><Link to={`/vendas/${x.saleId}`}>Devolução da venda {osNumber(x.saleId)}</Link><small>{METHOD_LABEL[x.method!]}, {formatDateTime(x.createdAt)}, {x.author}{x.voided && ', cancelada'}</small></td><td className="num">{money(-x.amountCents)}</td></tr>
          ))}</tbody></table> : <p className="muted">Nada recebido neste dia.</p>}
        </section>
        <Expenses key={day} data={data} onChange={setData} /></div>
        <div className="stack">
          <section className="card stack"><h2>Saldo do dia</h2>
            <table className="lines"><thead><tr><th>Forma</th><th className="num">Entrou</th><th className="num">Saiu</th></tr></thead>
              <tbody>{METHODS.map((m) => <tr key={m}><td>{METHOD_LABEL[m]}</td><td className="num">{money(sum(m).received)}</td><td className="num">{money(sum(m).spent)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Saldo</th><td className="num" colSpan={2}>{money(sum().balance)}</td></tr></tfoot></table></section>
          <Closing key={day} data={data} cash={sum('cash').balance} onChange={setData} />
        </div>
      </div>}
    </>
  );
}

function Expenses({ data, onChange }: { data: CashDay; onChange: (d: CashDay) => void }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const path = `/admin/cash/${data.day}/expenses`;
  return (
    <section className="card stack"><div className="split"><h2>Despesas</h2>{!data.closing && !open && <button className="btn" onClick={() => setOpen(true)}>Registrar despesa</button>}</div>
      {open && !data.closing && <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void run(async () => { onChange(await api('POST', path, { ...values, amountCents: readMoney(values, 'amountCents') })); setOpen(false); }, 'Despesa registrada');
      }}>
        <div className="grid">
          <div className="field"><label htmlFor="expense-kind">Tipo</label><select id="expense-kind" name="kind" defaultValue="bills">{MANUAL_EXPENSE_KINDS.map((k) => <option key={k} value={k}>{EXPENSE_LABEL[k]}</option>)}</select></div>
          <Field label="Descrição" name="description" required maxLength={200} placeholder="Conta de luz" error={error} />
          <Field label="Valor em reais" name="amountCents" inputMode="decimal" required placeholder="0,00" error={error} />
          <div className="field"><label htmlFor="expense-method">Forma</label><select id="expense-method" name="method">{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></div>
        </div>
        <div className="actions"><button className="btn primary" disabled={busy}>Salvar despesa</button><button type="button" className="btn" onClick={() => setOpen(false)}>Descartar</button></div>
      </form>}
      {data.expenses.length ? <ul className="team">{data.expenses.map((x) => (
        <li key={x.id} className={x.voided ? 'voided' : undefined}><div><strong>{money(x.amountCents)}</strong> {x.description}<small>{EXPENSE_LABEL[x.kind]}, {METHOD_LABEL[x.method]}, {x.author}{x.voided && ', cancelada'}</small></div>
          {!x.voided && !data.closing && x.kind !== 'devices' && <button className="btn" disabled={busy} aria-label={`Cancelar despesa ${x.description}`} onClick={() => { if (confirm('Cancelar esta despesa?')) void run(async () => onChange(await api('POST', `${path}/${x.id}/void`)), 'Despesa cancelada'); }}>Cancelar</button>}</li>
      ))}</ul> : !open && <p className="muted">Nenhuma despesa neste dia.</p>}
      <Alert error={error} />
    </section>
  );
}

function Closing({ data, cash, onChange }: { data: CashDay; cash: number; onChange: (d: CashDay) => void }) {
  const { busy, error, run } = useAction();
  const admin = useSession().user.role === 'admin';
  const c = data.closing;
  const path = `/admin/cash/${data.day}/closing`;
  if (c) {
    const difference = c.countedCents - c.expectedCents;
    return (
      <section className="card stack"><h2>Caixa fechado</h2>
        <table className="lines"><tbody>
          <tr><td>Troco inicial</td><td className="num">{money(c.openingCents)}</td></tr>
          <tr><td>Esperado na gaveta</td><td className="num">{money(c.expectedCents)}</td></tr>
          <tr><td>Contado</td><td className="num">{money(c.countedCents)}</td></tr></tbody>
          <tfoot><tr><th scope="row">{difference < 0 ? 'Faltou' : difference > 0 ? 'Sobrou' : 'Diferença'}</th><td className={difference ? 'num late' : 'num'}>{money(Math.abs(difference))}</td></tr></tfoot></table>
        {c.note && <p>{c.note}</p>}
        <p className="muted">Fechado por {c.author}, {formatDateTime(c.createdAt)}</p>
        {admin && <div><button className="btn" disabled={busy} onClick={() => { if (confirm('Reabrir o caixa? A contagem deste dia será apagada.')) void run(async () => onChange(await api('DELETE', path)), 'Caixa reaberto'); }}>Reabrir caixa</button></div>}
        <Alert error={error} />
      </section>
    );
  }
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => onChange(await api('POST', path, { openingCents: readMoney(values, 'openingCents'), countedCents: readMoney(values, 'countedCents'), note: values.note })), 'Caixa fechado');
    }}>
      <h2>Fechar o caixa</h2>
      <p className="muted">Saldo em dinheiro no dia: {money(cash)}. Depois de fechar, este dia não aceita novos lançamentos.</p>
      <Field label="Troco inicial em reais" name="openingCents" inputMode="decimal" required defaultValue="0,00" error={error} />
      <Field label="Dinheiro contado na gaveta" name="countedCents" inputMode="decimal" required placeholder="0,00" error={error} />
      <Field label="Observação" name="note" maxLength={500} error={error} />
      <Alert error={error} />
      <div><button className="btn primary" disabled={busy}>Fechar caixa</button></div>
    </form>
  );
}

/** Evita mostrar "-R$ 0,00". */
const minus = (cents: number) => money(cents ? -cents : 0);

function ReportsPage() {
  const [range, setRange] = useState({ from: `${today().slice(0, 8)}01`, to: today() });
  const { data: r, error, loading, reload } = useGet<Report>(`/admin/reports?from=${range.from}&to=${range.to}`);
  const decided = r ? r.approved + r.rejected : 0;
  const totals = r && reportTotals(r);
  const Row = ({ label, children }: { label: string; children: ReactNode }) => <tr><td>{label}</td><td className="num">{children}</td></tr>;
  return (
    <>
      <PageHead title="Relatórios" subtitle="Resultado do período escolhido.">{(['from', 'to'] as const).map((k) => (
        <div className="field" key={k}><label htmlFor={k}>{k === 'from' ? 'De' : 'Até'}</label><input id={k} type="date" value={range[k]} onChange={(e) => e.target.value && setRange({ ...range, [k]: e.target.value })} /></div>
      ))}<Export {...range} /><Link className="btn end" to={`/relatorios/lucro?de=${range.from}&ate=${range.to}`}>O que dá mais lucro</Link></PageHead>
      <GoalCard />
      {!r || !totals ? <Loading error={error} retry={reload} /> : <div className="reports" aria-busy={loading}>
        <section className="card stack"><h2>Lucro do período</h2>
          <table className="lines"><tbody><Row label="Ordens entregues e taxas de diagnóstico">{money(r.billedCents + r.feesCents)}</Row><Row label="Vendas de balcão, menos devoluções">{money(r.salesCents)}</Row>
            <Row label="Custo das peças usadas e vendidas">{minus(r.partsCostCents + r.salesCostCents)}</Row><Row label="Taxa da maquininha">{minus(r.cardFeesCents)}</Row>{EXPENSE_KINDS.filter(countsAsCost).map((k) => <Row key={k} label={EXPENSE_LABEL[k]}>{minus(totals.expense(k))}</Row>)}</tbody>
            <tfoot><Row label={totals.profit < 0 ? 'Prejuízo' : 'Lucro'}>{money(Math.abs(totals.profit))}</Row></tfoot></table>
          <p className="muted">Compra de peças, compra de usados e retirada do dono não entram aqui: peças e aparelhos contam pelo custo quando são usados ou vendidos, e a retirada é uso do lucro. A taxa da maquininha vale para os cartões recebidos no período, com o percentual de Ajustes.</p></section>
        <section className="card stack"><h2>Dinheiro que entrou e saiu</h2>
          <table className="lines"><tbody><Row label="Recebido">{money(totals.received)}</Row><Row label="Taxa da maquininha">{minus(r.cardFeesCents)}</Row>{EXPENSE_KINDS.map((k) => <Row key={k} label={EXPENSE_LABEL[k]}>{minus(totals.expense(k))}</Row>)}</tbody>
            <tfoot><Row label="Saldo">{money(totals.balance)}</Row></tfoot></table></section>
        <section className="card stack"><h2>Recebido por forma</h2>
          <table className="lines"><tbody>{METHODS.map((m) => <Row key={m} label={METHOD_LABEL[m]}>{money(r.received.find((x) => x.method === m)?.cents ?? 0)}</Row>)}</tbody>
            <tfoot><Row label="Total">{money(totals.received)}</Row></tfoot></table></section>
        <section className="card stack"><h2>Ordens entregues</h2>
          <table className="lines"><tbody><Row label="Quantidade">{r.delivered}</Row><Row label="Valor dos serviços e peças">{money(r.billedCents)}</Row><Row label="Taxas de diagnóstico de recusados">{money(r.feesCents)}</Row><Row label="Custo das peças do estoque">{money(r.partsCostCents)}</Row></tbody>
            <tfoot><Row label="Sobra antes de outras despesas">{money(r.billedCents + r.feesCents - r.partsCostCents)}</Row></tfoot></table></section>
        <section className="card stack"><h2>Atendimento</h2>
          <table className="lines"><tbody><Row label="Vendas de balcão">{r.sales}</Row><Row label="Ordens abertas">{r.opened}</Row><Row label="Tempo médio até a entrega">{r.averageDays === null ? 'Sem entregas' : `${r.averageDays.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${Math.abs(r.averageDays) === 1 ? 'dia' : 'dias'}`}</Row>
            <Row label="Orçamentos aprovados">{r.approved}</Row><Row label="Orçamentos recusados">{r.rejected}{decided > 0 && ` (${Math.round((r.rejected / decided) * 100)}%)`}</Row><Row label="Garantias acionadas">{r.warranties}</Row></tbody></table></section>
        <section className="card stack"><h2>Entregas por técnico</h2>
          {r.technicians.length ? <table className="lines"><tbody>{r.technicians.map((t, i) => <tr key={i}><td>{t.name}<small>{t.delivered} {t.delivered === 1 ? 'ordem' : 'ordens'}{t.commissionCents > 0 && `, comissão de ${money(t.commissionCents)}`}</small></td><td className="num">{money(t.billedCents)}</td></tr>)}</tbody></table> : <p className="muted">Nenhuma entrega no período.</p>}
          {r.technicians.some((t) => t.commissionCents > 0) && <p className="muted">A comissão sai do lucro no dia em que é paga. <Link to="/comissoes">Pagar comissões</Link></p>}</section>
      </div>}
    </>
  );
}

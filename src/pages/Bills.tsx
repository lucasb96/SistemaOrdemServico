import { CalendarClock, Plus } from 'lucide-react';
import { useState } from 'react';
import { type Bill, BILL_WARNING_DAYS, type BillList, EXPENSE_LABEL, MANUAL_EXPENSE_KINDS, money } from '../../shared/domain.ts';
import { api, centsToInput, daysSince, formatDate, formValues, readMoney, today, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Field, Loading, MethodSelect, PageHead } from '../ui.tsx';
import { AdminOnly } from './Finance.tsx';

export const Bills = () => <AdminOnly><BillsPage /></AdminOnly>;

function BillsPage() {
  const { data, error, reload, setData } = useGet<BillList>('/admin/bills');
  const [open, setOpen] = useState<string | null>(null);
  const props = (b: Bill) => ({ bill: b, mode: open === `pagar-${b.id}` ? 'pay' as const : open === `editar-${b.id}` ? 'edit' as const : null, onOpen: (mode: 'pagar' | 'editar') => setOpen(`${mode}-${b.id}`), onClose: () => setOpen(null), onChange: (d: BillList) => { setData(d); setOpen(null); } });
  const day = today();
  const late = data?.open.filter((b) => b.due < day) ?? [];
  const soon = data?.open.filter((b) => b.due >= day && daysSince(b.due) >= -30) ?? [];
  const later = data?.open.filter((b) => b.due >= day && daysSince(b.due) < -30) ?? [];
  return (
    <>
      <PageHead title="Contas a pagar" subtitle={`O Painel avisa ${BILL_WARNING_DAYS} dias antes do vencimento.`}>{open !== 'nova' && <button className="btn primary" onClick={() => setOpen('nova')}><Plus aria-hidden />Nova conta</button>}</PageHead>
      {open === 'nova' && <section className="card"><BillForm onClose={() => setOpen(null)} onChange={(d) => { setData(d); setOpen(null); }} /></section>}
      {!data ? <Loading error={error} retry={reload} /> : <>
        {!data.open.length && open !== 'nova' && <Empty icon={<CalendarClock />}><p>Nenhuma conta em aberto. Cadastre aluguel, luz, internet e fornecedores para não perder o vencimento.</p></Empty>}
        {([['Vencidas', late], ['Próximos 30 dias', soon], ['Mais adiante', later]] as const).filter(([, list]) => list.length).map(([title, list]) => (
          <section key={title} className="card stack"><div className="split"><h2>{title}</h2><strong className={list === late ? 'total late' : 'total'}>{money(list.reduce((n, b) => n + b.amountCents, 0))}</strong></div>
            <ul className="team">{list.map((b) => <Row key={b.id} {...props(b)} />)}</ul></section>
        ))}
        {data.paid.length > 0 && <section className="card stack"><h2>Pagas</h2>
          <ul className="team">{data.paid.map((b) => <li key={b.id}><div><strong>{b.description}</strong><small>Paga em {formatDate(b.paidDay!)}, vencia em {formatDate(b.due)}</small></div><strong>{money(b.paidCents!)}</strong></li>)}</ul>
          <p className="muted">Pagou por engano? Cancele a despesa no Caixa do dia e a conta volta a ficar em aberto.</p></section>}
      </>}
    </>
  );
}

function dueText(due: string) {
  const days = -daysSince(due);
  return days < 0 ? `Venceu ${days === -1 ? 'ontem' : `há ${-days} dias`}` : days === 0 ? 'Vence hoje' : days === 1 ? 'Vence amanhã' : `Vence em ${days} dias`;
}

type RowProps = { bill: Bill; mode: 'pay' | 'edit' | null; onOpen: (mode: 'pagar' | 'editar') => void; onClose: () => void; onChange: (d: BillList) => void };
function Row({ bill, mode, onOpen, onClose, onChange }: RowProps) {
  const { busy, error, run } = useAction();
  if (mode === 'edit') return <li><BillForm bill={bill} onClose={onClose} onChange={onChange} /></li>;
  if (mode === 'pay') return (
    <li><form className="stack edit" onSubmit={(e) => {
      e.preventDefault();
      const values = formValues(e.currentTarget);
      void run(async () => onChange(await api('POST', `/admin/bills/${bill.id}/pay`, { method: values.method, amountCents: readMoney(values, 'amountCents') })), 'Pagamento registrado no caixa de hoje');
    }}>
      <h3>Pagar {bill.description}</h3>
      <div className="grid"><Field label="Valor pago em reais" name="amountCents" inputMode="decimal" required autoFocus defaultValue={centsToInput(bill.amountCents)} hint="Ajuste se houve juros ou desconto" error={error} />
        <div className="field"><label htmlFor="bill-method">Forma</label><MethodSelect id="bill-method" name="method" defaultValue="pix" /></div></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Confirmar pagamento</button><button type="button" className="btn" onClick={onClose}>Voltar</button></div>
    </form></li>
  );
  return (
    <li><div><strong>{bill.description}</strong><small className={bill.due < today() ? 'field-error' : undefined}>{dueText(bill.due)}, {formatDate(bill.due)}</small><small>{EXPENSE_LABEL[bill.kind]}{bill.monthly && ', repete todo mês'}</small></div>
      <strong className="total">{money(bill.amountCents)}</strong>
      <div className="actions"><button className="btn primary" aria-label={`Pagar ${bill.description}`} onClick={() => onOpen('pagar')}>Pagar</button><button className="btn" aria-label={`Editar ${bill.description}`} onClick={() => onOpen('editar')}>Editar</button></div></li>
  );
}

function BillForm({ bill, onClose, onChange }: { bill?: Bill; onClose: () => void; onChange: (d: BillList) => void }) {
  const { busy, error, run } = useAction();
  return (
    <form className="stack edit" onSubmit={(e) => {
      e.preventDefault();
      const { monthly, ...values } = formValues(e.currentTarget);
      void run(async () => onChange(await api(bill ? 'PUT' : 'POST', bill ? `/admin/bills/${bill.id}` : '/admin/bills', { ...values, monthly: monthly === 'on', amountCents: readMoney(values, 'amountCents') })), 'Conta salva');
    }}>
      {!bill && <h2>Nova conta</h2>}
      <div className="grid">
        <Field label="Descrição" name="description" required maxLength={200} placeholder="Aluguel" defaultValue={bill?.description} error={error} />
        <Field label="Valor em reais" name="amountCents" inputMode="decimal" required placeholder="0,00" defaultValue={bill && centsToInput(bill.amountCents)} error={error} />
        <Field label="Vencimento" name="due" type="date" required defaultValue={bill?.due ?? today()} error={error} />
        <div className="field"><label htmlFor="bill-kind">Tipo</label><select id="bill-kind" name="kind" defaultValue={bill?.kind ?? 'bills'}>{MANUAL_EXPENSE_KINDS.map((k) => <option key={k} value={k}>{EXPENSE_LABEL[k]}</option>)}</select></div>
      </div>
      <label className="check"><input type="checkbox" name="monthly" defaultChecked={bill?.monthly} />Repetir todo mês. Ao pagar, a próxima é criada sozinha.</label>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar</button><button type="button" className="btn" onClick={onClose}>Descartar</button>
        {bill && <button type="button" className="btn quiet danger" disabled={busy} onClick={() => { if (confirm(`Excluir a conta ${bill.description}?${bill.monthly ? ' Ela deixa de se repetir.' : ''}`)) void run(async () => onChange(await api('POST', `/admin/bills/${bill.id}/cancel`)), 'Conta excluída'); }}>Excluir conta</button>}</div>
    </form>
  );
}

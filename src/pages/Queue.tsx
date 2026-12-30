import { BellRing, Check } from 'lucide-react';
import { Link } from 'react-router';
import type { QueueItem } from '../../shared/domain.ts';
import { MESSAGE_LABEL, type MessageKind } from '../../shared/messages.ts';
import { useSession } from '../App.tsx';
import { ago, api, daysSince, deviceName, formatDate, money, osNumber, today, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead, Tag, WhatsApp } from '../ui.tsx';
import { AppointmentWhatsApp } from './Appointments.tsx';
import { InstallmentWhatsApp } from './Balances.tsx';
import { InvoiceWhatsApp } from './Companies.tsx';
import { EstimateWhatsApp } from './Estimates.tsx';

const HINT: Partial<Record<MessageKind, string>> = {
  ready: 'O aparelho ficou pronto e o cliente ainda não foi avisado, ou não veio em uma semana.', quote: 'Orçamentos liberados. Voltam para a fila a cada dois dias sem resposta.',
  expired: 'O prazo acabou sem resposta.', installment: 'Parcelas que vencem hoje ou já venceram.', debt: 'Aparelhos já entregues com valor em aberto.',
  invoice: 'Faturas fechadas que ainda não foram enviadas, e as que já venceram.', loan: 'O conserto acabou ou o prazo passou, e o aparelho reserva não voltou.', estimate: 'Pediram preço há alguns dias e não voltaram. O lembrete é um só.',
  appointment: 'Horários de hoje e de amanhã que ainda não foram confirmados.',
  forgotten: 'Prontos há 30 dias ou mais.', review: 'Entregues há alguns dias. Pergunte se está tudo certo.',
};
const detail = (i: QueueItem) => (i.appointment ? `${i.since === today() ? 'Hoje' : 'Amanhã'}, às ${i.appointment.time}${i.appointment.kind === 'visit' ? ', visita' : ''}` : i.kind === 'installment' ? `Parcela ${i.installment!.number} de ${i.installment!.count}, ${money(i.cents)}, ${daysSince(i.since) ? `venceu em ${formatDate(i.since)}` : 'vence hoje'}`
  : i.invoice ? `Fatura ${osNumber(i.invoice.id)}, ${money(i.cents)}, ${i.since < today() ? 'venceu' : 'vence'} em ${formatDate(i.since)}` : i.estimate ? `${i.estimate.service}, ${money(i.cents)}, ${ago(i.since)}`
  : i.kind === 'loan' ? `${i.order!.loaner}, ${daysSince(i.since) > 0 ? `devia ter voltado em ${formatDate(i.since)}` : 'o conserto já acabou'}`
  : i.kind === 'ready' || i.kind === 'forgotten' ? `Pronto ${ago(i.since)}` : i.kind === 'quote' ? `Enviado ${ago(i.since)}` : i.kind === 'expired' ? `Venceu em ${formatDate(i.order!.quoteUntil!)}` : `${i.kind === 'debt' ? `Deve ${money(i.cents)}, e` : 'E'}ntregue ${ago(i.since)}`);

/** Cada aviso é de uma ordem, parcela, fatura ou orçamento rápido. */
function target(i: QueueItem) {
  if (i.order) return { key: `o${i.order.id}`, to: `/ordens/${i.order.id}`, path: `/orders/${i.order.id}/notices`, name: i.order.customerName, info: [deviceName(i.order), i.order.customerPhone], mark: <Tag id={i.order.id} /> };
  if (i.installment) return { key: `p${i.installment.id}`, to: `/vendas/${i.installment.saleId}`, path: `/sales/${i.installment.saleId}/notices`, name: i.installment.customerName, info: [i.installment.customerPhone], mark: <strong>Venda {osNumber(i.installment.saleId)}</strong> };
  if (i.invoice) return { key: `f${i.invoice.id}`, to: `/faturas/${i.invoice.id}`, path: `/company-invoices/${i.invoice.id}/notices`, name: i.invoice.customerName, info: [i.invoice.customerPhone], mark: <strong>Fatura {osNumber(i.invoice.id)}</strong> };
  if (i.appointment) return { key: `h${i.appointment.id}`, to: '/agenda', path: `/appointments/${i.appointment.id}/notices`, name: i.appointment.name, info: [[i.appointment.deviceType, i.appointment.model].filter(Boolean).join(' '), i.appointment.phone], mark: <strong>Horário</strong> };
  const e = i.estimate!;
  return { key: `e${e.id}`, to: `/orcamentos?id=${e.id}`, path: `/estimates/${e.id}/notices`, name: e.name, info: [deviceName(e), e.phone], mark: <strong>Preço passado</strong> };
}

export function Queue() {
  const { shop } = useSession();
  const { data, error, reload } = useGet<QueueItem[]>('/queue');
  const { busy, error: failed, run } = useAction();
  const kinds = [...new Set(data?.map((i) => i.kind))];
  return (
    <>
      <PageHead title="Avisos de hoje" subtitle="Quem precisa de uma mensagem agora. Depois de avisado, o cliente sai da lista." />
      <Alert error={failed} />
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <Empty icon={<BellRing />}><p>Ninguém para avisar agora. Quando um aparelho ficar pronto ou um orçamento esperar resposta, o cliente aparece aqui.</p></Empty>
        : kinds.map((kind) => { const items = data.filter((i) => i.kind === kind); return (
          <section key={kind} className="card stack"><div className="split"><h2>{MESSAGE_LABEL[kind]}</h2><strong className="total">{items.length}</strong></div>
            <p className="muted">{HINT[kind]}</p>
            <ul className="team balances">{items.map((i) => {
              const { key, to, path, name, info, mark } = target(i);
              return <li key={key}>
                <Link className="plain" to={to}>{mark}</Link>
                <div><strong>{name}</strong><small>{info.filter(Boolean).join(', ')}</small>
                  <small>{detail(i)}{i.lastNotice && `. Último aviso ${ago(i.lastNotice)}`}</small></div>
                <button className="btn quiet" disabled={busy} aria-label={`${name} já foi avisado`} title="Avisei por telefone ou na loja" onClick={() => void run(async () => { await api('POST', path, { kind, other: true }); await reload(); }, 'Aviso anotado')}><Check aria-hidden />Já avisei</button>
                {i.order ? <WhatsApp shop={shop} order={i.order} kind={kind} cents={i.cents} days={daysSince(i.since)} label="Avisar" name={`Avisar ${name} no WhatsApp`} primary onSent={() => void reload()} />
                  : i.invoice ? <InvoiceWhatsApp invoice={i.invoice} label="Avisar" primary onSent={reload} /> : i.estimate ? <EstimateWhatsApp estimate={i.estimate} kind="estimate" label="Avisar" primary onSent={reload} />
                  : i.appointment ? <AppointmentWhatsApp appointment={i.appointment} label="Avisar" primary onSent={reload} />
                  : <InstallmentWhatsApp item={i.installment!} label="Avisar" primary onSent={reload} />}</li>;
            })}</ul></section>); })}
      {data && <p className="muted">O sistema anota que a conversa foi aberta. Quem envia a mensagem é você, no WhatsApp. Os textos ficam em Ajustes, Mensagens.</p>}
    </>
  );
}

import { BellRing, Check } from 'lucide-react';
import { Link } from 'react-router';
import type { QueueItem } from '../../shared/domain.ts';
import { MESSAGE_LABEL, type MessageKind } from '../../shared/messages.ts';
import { useSession } from '../App.tsx';
import { ago, api, daysSince, deviceName, formatDate, money, osNumber, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead, Tag, WhatsApp } from '../ui.tsx';
import { InstallmentWhatsApp } from './Balances.tsx';

const HINT: Partial<Record<MessageKind, string>> = {
  ready: 'O aparelho ficou pronto e o cliente ainda não foi avisado, ou não veio em uma semana.', quote: 'Orçamentos liberados. Voltam para a fila a cada dois dias sem resposta.',
  expired: 'O prazo acabou sem resposta.', installment: 'Parcelas que vencem hoje ou já venceram.', debt: 'Aparelhos já entregues com valor em aberto.',
  forgotten: 'Prontos há 30 dias ou mais.', review: 'Entregues há alguns dias. Pergunte se está tudo certo.',
};
const detail = (i: QueueItem) => (i.kind === 'installment' ? `Parcela ${i.installment!.number} de ${i.installment!.count}, ${money(i.cents)}, ${daysSince(i.since) ? `venceu em ${formatDate(i.since)}` : 'vence hoje'}`
  : i.kind === 'ready' || i.kind === 'forgotten' ? `Pronto ${ago(i.since)}` : i.kind === 'quote' ? `Enviado ${ago(i.since)}` : i.kind === 'expired' ? `Venceu em ${formatDate(i.order!.quoteUntil!)}` : `${i.kind === 'debt' ? `Deve ${money(i.cents)}, e` : 'E'}ntregue ${ago(i.since)}`);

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
              const name = i.order?.customerName ?? i.installment!.customerName;
              const path = i.order ? `/orders/${i.order.id}/notices` : `/sales/${i.installment!.saleId}/notices`;
              return <li key={i.order ? i.order.id : `p${i.installment!.id}`}>
                <Link className="plain" to={i.order ? `/ordens/${i.order.id}` : `/vendas/${i.installment!.saleId}`}>{i.order ? <Tag id={i.order.id} /> : <strong>Venda {osNumber(i.installment!.saleId)}</strong>}</Link>
                <div><strong>{name}</strong><small>{[i.order && deviceName(i.order), i.order?.customerPhone ?? i.installment!.customerPhone].filter(Boolean).join(', ')}</small>
                  <small>{detail(i)}{i.lastNotice && `. Último aviso ${ago(i.lastNotice)}`}</small></div>
                <button className="btn quiet" disabled={busy} aria-label={`${name} já foi avisado`} title="Avisei por telefone ou na loja" onClick={() => void run(async () => { await api('POST', path, { kind, other: true }); await reload(); }, 'Aviso anotado')}><Check aria-hidden />Já avisei</button>
                {i.order ? <WhatsApp shop={shop} order={i.order} kind={kind} cents={i.cents} days={daysSince(i.since)} label="Avisar" name={`Avisar ${name} no WhatsApp`} primary onSent={() => void reload()} />
                  : <InstallmentWhatsApp item={i.installment!} label="Avisar" primary onSent={reload} />}</li>;
            })}</ul></section>); })}
      {data && <p className="muted">O sistema anota que a conversa foi aberta. Quem envia a mensagem é você, no WhatsApp. Os textos ficam em Ajustes, Mensagens.</p>}
    </>
  );
}

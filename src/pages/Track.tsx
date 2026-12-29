import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { type PublicOrder, STAGE_LABEL, STATUS_LABEL, type Status, totalCents } from '../../shared/domain.ts';
import { api, feeText, formatDate, formatDateTime, formValues, money, osNumber, useAction, useGet, whatsappUrl } from '../lib.ts';
import { Alert, Field, Loading, Tag } from '../ui.tsx';
import { PixBox } from '../Qr.tsx';
import { ChecklistView } from './Checklist.tsx';
import { ItemList } from './Order.tsx';
import { PhotoGrid } from './Photos.tsx';

const STEPS = ['Recebido', 'Em análise', 'Orçamento', 'Conserto', 'Pronto', 'Entregue'];
const STEP_OF: Record<Status, number> = { received: 0, diagnosing: 1, awaiting_approval: 2, approved: 2, rejected: 2, waiting_part: 3, repairing: 3, ready: 4, delivered: 5, canceled: -1 };
const HEADLINE: Record<Status, string> = {
  received: 'Recebemos seu aparelho', diagnosing: 'Estamos analisando seu aparelho', awaiting_approval: 'Seu orçamento está pronto',
  approved: 'Orçamento aprovado', rejected: 'Orçamento recusado', waiting_part: 'Aguardando a chegada de uma peça', repairing: 'Seu aparelho está em conserto',
  ready: 'Pronto para retirada', delivered: 'Aparelho entregue', canceled: 'Ordem cancelada',
};

export function Track() {
  const { token = '' } = useParams();
  const path = `/public/${encodeURIComponent(token)}`;
  const { data: o, error, reload } = useGet<PublicOrder>(path);
  const { busy, error: actionError, run } = useAction();
  useEffect(() => { if (o) document.title = `Ordem ${osNumber(o.id)} | ${o.shop.name}`; }, [o]);
  if (!o) return <Loading error={error} retry={reload} />;
  const step = STEP_OF[o.status];
  return (
    <div className="track">
      <header><strong>{o.shop.name}</strong><Tag id={o.id} /></header>
      <main className="stack">
        <div><p className="muted">Olá, {o.firstName}</p><h1>{HEADLINE[o.status]}</h1>
          <p>{o.device}{o.dueDate && !['delivered', 'canceled', 'ready'].includes(o.status) && `, previsão para ${formatDate(o.dueDate)}`}</p></div>
        {step >= 0 && <ol className="steps">{STEPS.map((label, i) => (
          <li key={label} className={i < step || step === 5 ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
            <span aria-hidden>{(i < step || step === 5) && <Check />}</span>{label}</li>
        ))}</ol>}
        {o.quoteStatus !== 'none' && (
          <section className="card stack">
            <h2>Orçamento</h2>
            {o.diagnosis && <p>{o.diagnosis}</p>}
            <ItemList order={o} />
            {feeText(o) && <p className={o.quoteStatus === 'rejected' ? undefined : 'note'}>{feeText(o)}</p>}
            {o.paidCents > 0 && <p>Pago: {money(o.paidCents)}{o.dueCents > o.paidCents && `. Falta: ${money(o.dueCents - o.paidCents)}`}</p>}
            {o.quoteStatus === 'sent' ? (
              <form className="stack" onSubmit={(e) => {
                e.preventDefault();
                const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'rejected' ? 'rejected' : 'approved';
                if (decision === 'rejected' && !confirm(o.diagnosticFeeCents ? `Recusar o orçamento? Será cobrada a taxa de diagnóstico de ${money(o.diagnosticFeeCents)}.` : 'Recusar o orçamento?')) return;
                const { name } = formValues(e.currentTarget);
                void run(async () => { await api('POST', `${path}/decision`, { decision, name, version: o.quoteVersion }); await reload(); });
              }}>
                <Field label="Seu nome completo" name="name" required maxLength={120} autoComplete="name" error={actionError} />
                <Alert error={actionError} />
                {actionError?.status === 409 && <button type="button" className="btn" onClick={() => void reload()}>Atualizar</button>}
                <button className="btn primary big" value="approved" disabled={busy}>Aprovar {money(totalCents(o.items))}</button>
                <button className="btn big" value="rejected" disabled={busy}>Recusar</button>
              </form>
            ) : <p className="note">{STATUS_LABEL[o.quoteStatus]}.</p>}
          </section>
        )}
        {o.pix && <section className="card stack"><h2>Pagar com Pix</h2><PixBox code={o.pix} cents={o.dueCents - o.paidCents} />
          <p className="muted">Antes de confirmar no banco, confira o nome de quem recebe. A loja verifica o pagamento e atualiza esta página, o que pode levar um tempo.</p></section>}
        <section className="card stack"><h2>Andamento</h2>
          <ol className="events">{o.events.map((e) => <li key={e.id}><p>{e.message}</p><small>{formatDateTime(e.createdAt)}</small></li>)}</ol></section>
        {o.warrantyUntil && <p className="note">Garantia até {formatDate(o.warrantyUntil)}.</p>}
        {o.photos.length > 0 && <section className="card stack"><h2>Fotos do aparelho</h2>
          {(['in', 'out'] as const).map((stage) => ({ stage, photos: o.photos.filter((p) => p.stage === stage) })).filter((g) => g.photos.length > 0)
            .map(({ stage, photos }) => <div key={stage} className="stack"><h3>{STAGE_LABEL[stage]}</h3><PhotoGrid photos={photos} stage={stage} base={`${path}/photos`} /></div>)}</section>}
        <section className="card stack"><h2>Defeito relatado</h2><p>{o.reportedIssue}</p>
          {o.quoteStatus === 'none' && o.status !== 'delivered' && o.status !== 'canceled' && feeText(o) && <p className="note">{feeText(o)}</p>}</section>
        {o.checklist && <section className="card stack"><h2>Verificação na entrada</h2><ChecklistView value={o.checklist} /></section>}
        {(o.shop.phone || o.shop.address) && <footer>
          {o.shop.address && <p>{o.shop.address}</p>}
          {o.shop.phone && <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(o.shop.phone, `Olá! Sobre a ordem ${osNumber(o.id)}.`)}>Falar com a loja: {o.shop.phone}</a>}
        </footer>}
      </main>
    </div>
  );
}

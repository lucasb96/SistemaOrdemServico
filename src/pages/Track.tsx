import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { hasOptions, logoUrl, orderTotal, pickItem, type PublicOrder, STAGE_LABEL, STATUS_LABEL, type Status } from '../../shared/domain.ts';
import { api, feeText, formatDate, formatDateTime, formValues, money, osNumber, today, useAction, useGet, whatsappUrl } from '../lib.ts';
import { applyTheme } from '../theme.ts';
import { Alert, Field, Loading, Steps, Tag } from '../ui.tsx';
import { PixBox } from '../Qr.tsx';
import { checklistTitle, ChecklistView } from './Checklist.tsx';
import { ChooseItems, ItemList } from './Order.tsx';
import { PhotoGrid } from './Photos.tsx';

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
  const [choice, setChoice] = useState<{ version: number; items: PublicOrder['items'] } | null>(null);
  useEffect(() => { if (o) document.title = `Ordem ${osNumber(o.id)} | ${o.shop.name}`; }, [o]);
  const color = o?.shop.themeColor;
  useEffect(() => { if (color) applyTheme(color); }, [color]);
  if (!o) return <Loading error={error} retry={reload} />;
  const answering = o.quoteStatus === 'sent' && !(o.quoteUntil && o.quoteUntil < today());
  // Se a loja refez o orçamento, a escolha antiga não vale.
  const items = choice?.version === o.quoteVersion ? choice.items : o.items;
  const choosing = answering && hasOptions(o.items);
  const total = orderTotal({ ...o, items });
  return (
    <div className="track">
      <header><span className="track-shop">{o.shop.logo && <img src={logoUrl(o.shop)} alt="" />}<strong>{o.shop.name}</strong></span><Tag id={o.id} /></header>
      <main className="stack">
        <div><p className="muted">Olá, {o.firstName}</p><h1>{HEADLINE[o.status]}</h1>
          <p>{o.device}{o.dueDate && !['delivered', 'canceled', 'ready'].includes(o.status) && `, previsão para ${formatDate(o.dueDate)}`}</p></div>
        <Steps status={o.status} />
        {o.quoteStatus !== 'none' && (
          <section className="card stack">
            <h2>Orçamento</h2>
            {o.diagnosis && <p>{o.diagnosis}</p>}
            {choosing ? <ChooseItems items={items} discount={o} onPick={(id) => setChoice({ version: o.quoteVersion, items: pickItem(items, id) })} /> : <ItemList order={o} />}
            {feeText(o) && <p className={o.quoteStatus === 'rejected' ? undefined : 'note'}>{feeText(o)}</p>}
            {o.paidCents > 0 && <p>Pago: {money(o.paidCents)}{(answering ? total : o.dueCents) > o.paidCents && `. Falta: ${money((answering ? total : o.dueCents) - o.paidCents)}`}</p>}
            {o.quoteStatus === 'sent' && o.quoteUntil && o.quoteUntil >= today() && <p className="muted">Vale até {formatDate(o.quoteUntil)}.</p>}
            {o.quoteStatus === 'sent' && o.quoteUntil && o.quoteUntil < today() ? <p className="note">Este orçamento venceu em {formatDate(o.quoteUntil)}. Fale com a loja para renovar.</p> : o.quoteStatus === 'sent' ? (
              <form className="stack" onSubmit={(e) => {
                e.preventDefault();
                const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'rejected' ? 'rejected' : 'approved';
                if (decision === 'rejected' && !confirm(o.diagnosticFeeCents ? `Recusar o orçamento? Será cobrada a taxa de diagnóstico de ${money(o.diagnosticFeeCents)}.` : 'Recusar o orçamento?')) return;
                const { name } = formValues(e.currentTarget);
                void run(async () => { await api('POST', `${path}/decision`, { decision, name, version: o.quoteVersion, ...(decision === 'approved' && { chosen: items.filter((i) => i.chosen).map((i) => i.id) }) }); await reload(); });
              }}>
                <Field label="Seu nome completo" name="name" required maxLength={120} autoComplete="name" error={actionError} />
                <Alert error={actionError} />
                {actionError?.status === 409 && <button type="button" className="btn" onClick={() => void reload()}>Atualizar</button>}
                <button className="btn primary big" value="approved" disabled={busy || !items.some((i) => i.chosen)}>Aprovar {money(total)}</button>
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
        {(o.checklist || o.checklistOut) && <section className="card stack"><h2>{checklistTitle(o)}</h2><ChecklistView value={o.checklist} out={o.checklistOut} /></section>}
        {(o.shop.phone || o.shop.address) && <footer>
          {o.shop.address && <p>{o.shop.address}</p>}
          {o.shop.phone && <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(o.shop.phone, `Olá! Sobre a ordem ${osNumber(o.id)}.`)}>Falar com a loja: {o.shop.phone}</a>}
        </footer>}
      </main>
    </div>
  );
}

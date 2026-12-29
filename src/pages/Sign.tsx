import { type PointerEvent, type ReactNode, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { type OrderDetail, orderTotal, type PhotoStage } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, deviceName, feeText, formatDate, formatDateTime, formValues, money, osNumber, useAction, useGet } from '../lib.ts';
import { Alert, Field, Loading } from '../ui.tsx';
import { ChecklistView } from './Checklist.tsx';

const SIGN_LABEL: Record<PhotoStage, string> = { in: 'Entrada', out: 'Retirada' };
const WIDTH = 900;
const HEIGHT = 300;

export function OrderSignatures({ order }: { order: OrderDetail }) {
  const closed = order.status === 'delivered' || order.status === 'canceled';
  const can = { in: !closed, out: order.status === 'ready' || (order.status === 'delivered' && !order.signatures.some((s) => s.stage === 'out')) };
  if (closed && !order.signatures.length && !can.out) return null;
  return (
    <section className="card stack"><h2>Assinaturas do cliente</h2>
      <ul className="team">{(['in', 'out'] as const).map((stage) => {
        const signed = order.signatures.find((s) => s.stage === stage);
        return <li key={stage}><div><strong>{SIGN_LABEL[stage]}</strong><small>{signed ? `${signed.name}, ${formatDateTime(signed.createdAt)}` : stage === 'out' && !can.out ? 'Libera quando o aparelho estiver pronto' : 'Sem assinatura'}</small></div>
          {can[stage] && <Link className="btn" to={`/ordens/${order.id}/assinar/${stage === 'in' ? 'entrada' : 'retirada'}`}>{signed ? 'Assinar de novo' : 'Assinar'}</Link>}</li>;
      })}</ul>
      <p className="muted">O cliente assina com o dedo no celular ou tablet, ou com o mouse aqui.</p>
    </section>
  );
}

/** Quadro para assinar com o dedo ou o mouse. `read` devolve a imagem, ou avisa que falta assinar. */
export function useSignature() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [length, setLength] = useState(0);
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * WIDTH, ((e.clientY - box.top) / box.height) * HEIGHT] as const;
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const context = e.currentTarget.getContext('2d')!;
    context.lineWidth = 4; context.lineCap = 'round'; context.lineJoin = 'round'; context.strokeStyle = '#15211d';
    context.beginPath(); context.moveTo(...point(e));
    drawing.current = true;
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = e.currentTarget.getContext('2d')!;
    context.lineTo(...point(e)); context.stroke();
    setLength((n) => n + 1);
  };
  return {
    clear: () => { canvas.current!.getContext('2d')!.clearRect(0, 0, WIDTH, HEIGHT); setLength(0); },
    read: () => { if (length < 5) throw new ApiError(0, 'Assine no quadro antes de confirmar.'); return canvas.current!.toDataURL('image/png'); },
    pad: (statement: ReactNode) => <div><p id="sign-label"><strong>{statement}</strong></p>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} className="signature-pad" role="img" aria-labelledby="sign-label" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} /></div>,
  };
}

export function Sign() {
  const { id, etapa } = useParams();
  const stage: PhotoStage = etapa === 'retirada' ? 'out' : 'in';
  const { shop } = useSession();
  const navigate = useNavigate();
  const { data: o, error: loadError, reload } = useGet<OrderDetail>(`/orders/${id}`);
  const { busy, error, run } = useAction();
  const signature = useSignature();
  if (!o) return <Loading error={loadError} retry={reload} />;
  return (
    <div className="sheet sign">
      <header className="split"><div><h1>{stage === 'in' ? 'Entrada do aparelho' : 'Retirada do aparelho'}</h1><p>{shop.name}</p></div><strong className="total">OS {osNumber(o.id)}</strong></header>
      <dl>
        <div><dt>Aparelho</dt><dd>{o.deviceType} {deviceName(o)}</dd></div>
        <div><dt>Recebido em</dt><dd>{formatDate(o.createdAt)}</dd></div>
        {stage === 'in' ? <><div><dt>Defeito relatado</dt><dd>{o.reportedIssue}</dd></div>
          {o.condition && <div><dt>Estado</dt><dd>{o.condition}</dd></div>}{o.accessories && <div><dt>Acessórios</dt><dd>{o.accessories}</dd></div>}</>
          : o.items.length > 0 && o.quoteStatus !== 'rejected' && <div><dt>Serviço</dt><dd>{o.items.filter((i) => i.chosen).map((i) => i.description).join(', ')}. Total: {money(orderTotal(o))}</dd></div>}
      </dl>
      {stage === 'in' && o.checklist && <ChecklistView value={o.checklist} />}
      {feeText(o) && <p>{feeText(o)}</p>}
      {stage === 'in' && shop.terms && <p className="terms">{shop.terms}</p>}
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const { name } = formValues(e.currentTarget);
        void run(async () => {
          await api('POST', `/orders/${o.id}/signatures/${stage}`, { name, image: signature.read() });
          void navigate(`/ordens/${o.id}`);
        });
      }}>
        <Field label="Nome de quem assina" name="name" required maxLength={120} autoComplete="off" defaultValue={o.customer.name} error={error} />
        {signature.pad(stage === 'in' ? 'Confirmo os dados acima e deixo o aparelho para análise.' : 'Confirmo que recebi o aparelho.')}
        <Alert error={error} />
        <div className="actions"><button className="btn primary big" disabled={busy}>Confirmar assinatura</button><button type="button" className="btn big" onClick={signature.clear}>Limpar</button><Link className="btn big" to={`/ordens/${o.id}`}>Voltar</Link></div>
      </form>
    </div>
  );
}

export function SignatureLines({ order }: { order: OrderDetail }) {
  if (!order.signatures.length) return <div className="signatures"><span>Assinatura do cliente</span><span>Responsável pela loja</span></div>;
  return (
    <div className="signatures signed">
      {order.signatures.map((s) => <div key={s.stage}><img src={`/api/orders/${order.id}/signatures/${s.stage}`} alt={`Assinatura de ${s.name}`} /><span>{SIGN_LABEL[s.stage]}: {s.name}, {formatDateTime(s.createdAt)}</span></div>)}
      <div><span>Responsável pela loja</span></div>
    </div>
  );
}

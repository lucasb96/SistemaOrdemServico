import { useState } from 'react';
import { DEFAULT_MESSAGES, MESSAGE_KINDS, MESSAGE_LABEL, type MessageKind, variablesOf } from '../../shared/messages.ts';
import { useSession } from '../App.tsx';
import { api, useAction } from '../lib.ts';
import { Alert, Area, Field } from '../ui.tsx';

const HINT: Partial<Record<MessageKind, string>> = {
  debt: 'Usado em A receber. Aqui também vale {valor}.',
  review: 'Usado nas ordens entregues. O link de avaliação vai no fim.',
};

export function Messages() {
  const { shop, reload } = useSession();
  const { busy, error, run } = useAction();
  const [messages, setMessages] = useState(shop.messages);
  const [reviewUrl, setReviewUrl] = useState(shop.reviewUrl);
  const [saved, setSaved] = useState(false);
  const change = (kind: MessageKind, value: string) => { setSaved(false); setMessages((all) => ({ ...all, [kind]: value })); };
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        const next = await api<typeof shop>('PUT', '/admin/messages', { messages, reviewUrl });
        setMessages(next.messages); setReviewUrl(next.reviewUrl);
        await reload(); setSaved(true);
      });
    }}>
      <h2>Mensagens do WhatsApp</h2>
      <p>Você sempre confere o texto antes de enviar. Estas palavras são trocadas pelos dados da ordem: {variablesOf('ready').map((v) => `{${v}}`).join(', ')}.</p>
      <p className="muted">O link de acompanhamento vai no fim quando o cliente consegue abri-lo.</p>
      {MESSAGE_KINDS.map((kind) => (
        <div key={kind} className="stack tight">
          <Area label={MESSAGE_LABEL[kind]} name={kind} errorKey={`messages.${kind}`} maxLength={1000} value={messages[kind]} hint={HINT[kind]} onChange={(e) => change(kind, e.target.value)} error={error} />
          {messages[kind] !== DEFAULT_MESSAGES[kind] && <div><button type="button" className="btn" aria-label={`Voltar ao texto original de ${MESSAGE_LABEL[kind]}`} onClick={() => change(kind, DEFAULT_MESSAGES[kind])}>Voltar ao texto original</button></div>}
        </div>
      ))}
      <Field label="Link para avaliar a loja" name="reviewUrl" type="url" placeholder="https://" value={reviewUrl} hint="Copie do Perfil da Empresa no Google, em Pedir avaliações" onChange={(e) => { setSaved(false); setReviewUrl(e.target.value); }} error={error} />
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>Salvar mensagens</button><span className="muted" role="status">{saved && 'Alterações salvas'}</span></div>
    </form>
  );
}

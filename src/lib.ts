import { useCallback, useEffect, useRef, useState } from 'react';
import { fillMessage, type MessageKind } from '../shared/messages.ts';
import { type Appointment, type CompanyInvoice, dueCents, type Estimate, methodText, money, type OpenInstallment, orderTotal, parseMoney, type OrderDetail, type Payment, type PhotoStage, type QuoteStatus, type Sale, type Shop, shopPix, signedCents, type Status } from '../shared/domain.ts';

export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(method === 'GET' ? {} : body instanceof Blob
        ? { headers: { 'content-type': body.type }, body }
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor. Verifique a rede e tente de novo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(res.status, data.error ?? 'Erro inesperado. Tente novamente.', data.fields);
  }
  return data as T;
}

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, 'Erro inesperado. Tente novamente.'));

export function useGet<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: ApiError }>({ path });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api<T>('GET', path);
      if (request === latest.current) setState({ path, data });
    } catch (e) {
      if (request === latest.current) setState({ path, error: asError(e) });
    }
  }, [path]);
  useEffect(() => {
    void reload();
    return () => { latest.current++; };
  }, [reload]);
  const setData = useCallback((data: T) => { latest.current++; setState({ path, data }); }, [path]);
  return { data: state.data, error: state.error, loading: state.path !== path, reload, setData };
}

/** Mostra um aviso curto no canto da tela. Quem desenha é o Toaster, em ui.tsx. */
export const toast = (message: string) => window.dispatchEvent(new CustomEvent('toast', { detail: message }));

/** Executa uma ação de cada vez, guardando o erro para exibir. `success` vira um aviso quando dá certo. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const running = useRef(false);
  const run = useCallback(async (action: () => Promise<unknown>, success?: string) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
      if (success) toast(success);
      return true;
    } catch (e) {
      setError(asError(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}

/** Reduz a foto e a regrava como JPEG, o que também descarta a localização embutida pelo celular. */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => { throw new ApiError(0, 'Não foi possível ler a imagem. Use uma foto JPG ou PNG.'); });
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => (blob ? resolve(blob) : reject(new ApiError(0, 'Não foi possível preparar a foto.'))), 'image/jpeg', 0.82));
}

export async function uploadPhotos(orderId: number, stage: PhotoStage, files: Blob[], ready = false) {
  for (const file of files) await api('POST', `/orders/${orderId}/photos/${stage}`, ready ? file : await compressPhoto(file));
}

export { money };
export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export { parseMoney };
/** Lê um campo de valor do formulário ou mostra o erro nele. */
export function readMoney(values: Record<string, string>, name: string): number {
  const cents = parseMoney(values[name] ?? '');
  if (cents === null) throw new ApiError(0, 'Confira o valor informado.', { [name]: 'Use um valor como 80,00.' });
  return cents;
}

/** Percentual digitado, como "12,5", em centésimos: 1250. */
export function readPercent(values: Record<string, string>, name: string): number {
  const value = parseMoney((values[name] ?? '').replace('%', '') || '0');
  if (value === null || value > 10_000) throw new ApiError(0, 'Confira o percentual informado.', { [name]: 'Use um percentual de 0 a 100, como 12,5.' });
  return value;
}
export const percentToInput = (bps: number) => (bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Baixa um arquivo gerado na hora. Passa pelo fetch para mostrar o erro na tela, em vez de abrir uma página em branco. */
export async function downloadFile(path: string, fallback: string) {
  const res = await fetch(`/api${path}`).catch(() => { throw new ApiError(0, 'Sem conexão com o servidor. Verifique a rede e tente de novo.'); });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? 'Não foi possível gerar o arquivo.');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await res.blob());
  link.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export const downloadSheet = (from: string, to: string) => downloadFile(`/admin/export?from=${from}&to=${to}`, 'bancada.xlsx');

export const osNumber = (id: number) => String(id).padStart(4, '0');
export const deviceName = (o: { deviceType: string; brand: string; model: string }) => [o.brand, o.model].filter(Boolean).join(' ') || o.deviceType;
export const formatDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Dias inteiros entre a data e hoje, pelo calendário. */
export const daysSince = (iso: string) => {
  const then = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Math.round((new Date().setHours(0, 0, 0, 0) - then.setHours(0, 0, 0, 0)) / 86_400_000);
};
export const ago = (iso: string) => { const n = daysSince(iso); return n <= 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`; };
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function isLate(o: { dueDate: string | null; status: string }) {
  return !!o.dueDate && o.dueDate < today() && !['ready', 'delivered', 'canceled'].includes(o.status);
}
/** Endereços que só abrem neste computador ou na rede da loja. */
export const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url);
export function feeText(o: { diagnosticFeeCents: number; quoteStatus: QuoteStatus }) {
  if (!o.diagnosticFeeCents || o.quoteStatus === 'approved') return '';
  const fee = money(o.diagnosticFeeCents);
  return o.quoteStatus === 'rejected' ? `Orçamento recusado. Taxa de diagnóstico: ${fee}.` : `Se o orçamento for recusado, será cobrada a taxa de diagnóstico de ${fee}.`;
}
export function whatsappUrl(phone: string, message: string) {
  const digits = phone.replace(/\D/g, '');
  // Sem telefone, o próprio WhatsApp pergunta para quem enviar.
  if (!digits) return `https://wa.me/?text=${encodeURIComponent(message)}`;
  return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}?text=${encodeURIComponent(message)}`;
}
export const trackingUrl = (shop: Shop, token: string) => `${shop.publicUrl || location.origin}/acompanhar/${token}`;
const KIND_OF: Partial<Record<Status, MessageKind>> = { awaiting_approval: 'quote', waiting_part: 'part', ready: 'ready' };
export const isExpired = (o: { status: Status; quoteUntil?: string | null }) => o.status === 'awaiting_approval' && !!o.quoteUntil && o.quoteUntil < today();
export const kindOf = (o: { status: Status; quoteUntil?: string | null }): MessageKind => (isExpired(o) ? 'expired' : KIND_OF[o.status] ?? 'update');
/** Mensagem pronta para o WhatsApp, com os textos de Ajustes. O link só vai junto quando o cliente consegue abri-lo. */
export function orderMessage(shop: Shop, o: { id: number; token: string; status: Status; customerName: string; deviceType: string; brand: string; model: string; quoteUntil?: string | null; loaner?: string }, kind: MessageKind = kindOf(o), cents = 0, days = 0) {
  const until = o.quoteUntil ? formatDate(o.quoteUntil) : '';
  const text = fillMessage(shop.messages[kind], { cliente: o.customerName.split(/\s+/)[0]!, loja: shop.name, ordem: osNumber(o.id), aparelho: deviceName(o), valor: money(cents), dias: String(days), validade: until, reserva: o.loaner ?? '' }) + (kind === 'quote' && until ? ` Ele vale até ${until}.` : '');
  if (kind === 'review') return shop.reviewUrl ? `${text} ${shop.reviewUrl}` : text;
  const url = trackingUrl(shop, o.token);
  if (isLocalUrl(url)) return text;
  const label = kind === 'quote' ? 'Veja e responda aqui' : kind === 'ready' || kind === 'forgotten' ? 'Detalhes' : kind === 'debt' ? (shop.pixKey ? 'Detalhes e Pix' : 'Detalhes') : 'Acompanhe por aqui';
  return `${text} ${label}: ${url}`;
}
/** Cobrança de uma parcela. Com chave Pix cadastrada, o código para pagar vai junto. */
export function installmentMessage(shop: Shop, i: OpenInstallment) {
  const text = fillMessage(shop.messages.installment, { cliente: i.customerName.split(/\s+/)[0]!, loja: shop.name, venda: osNumber(i.saleId), parcela: `${i.number} de ${i.count}`, valor: money(i.openCents), vencimento: formatDate(i.due) });
  const pix = shopPix(shop, `V${i.saleId}P${i.number}`, i.openCents);
  return pix ? `${text}\n\nPix copia e cola:\n${pix}` : text;
}
/** Preço passado sem ordem: `price` envia o valor, `estimate` lembra quem não voltou. */
export const estimateMessage = (shop: Shop, e: Estimate, kind: 'price' | 'estimate') => fillMessage(shop.messages[kind], { cliente: e.name.split(/\s+/)[0]!, loja: shop.name, aparelho: deviceName(e), servico: e.service, valor: money(e.priceCents) })
  + (e.until && e.until >= today() ? ` O valor vale até ${formatDate(e.until)}.` : '');
export const appointmentMessage = (shop: Shop, a: Appointment) => fillMessage(shop.messages.appointment, { cliente: a.name.split(/\s+/)[0]!, loja: shop.name, dia: `${new Date(`${a.day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' })}, ${formatDate(a.day).slice(0, 5)}`, hora: a.time, local: a.kind === 'visit' ? `visita no endereço ${a.address}` : 'aqui na loja' });
export const invoicePix = (shop: Shop, f: CompanyInvoice) => shopPix(shop, `F${f.id}`, f.openCents);
export function invoiceMessage(shop: Shop, f: CompanyInvoice) {
  const text = fillMessage(shop.messages.invoice, { cliente: f.customerName, loja: shop.name, fatura: osNumber(f.id), ordens: f.count === 1 ? '1 ordem' : `${f.count} ordens`, valor: money(f.openCents), vencimento: formatDate(f.due) });
  const pix = invoicePix(shop, f);
  return pix ? `${text}\n\nPix copia e cola:\n${pix}` : text;
}
/** Recibos em texto, para o WhatsApp. */
export const saleText = (shop: Shop, s: Sale) => [`*${shop.name}*`, `Venda ${osNumber(s.id)}, ${formatDate(s.day)}`, '', ...s.items.map((i) => `${i.quantity} × ${i.description}: ${money(i.quantity * i.unitCents)}`), ...(s.discountCents ? [`Desconto: ${money(s.discountCents)}`] : []), `*Total: ${money(s.totalCents)}*`,
  ...(s.creditCents ? [`Crédito da troca: ${money(s.creditCents)}`] : []), ...s.payments.map((p) => `${methodText(p)}: ${money(p.amountCents)}`), ...s.installments.map((i) => `Parcela ${i.number}, ${formatDate(i.due)}: ${money(i.amountCents)}${i.paidCents >= i.amountCents ? ' (paga)' : ''}`), ...(s.warrantyUntil ? ['', `Garantia até ${formatDate(s.warrantyUntil)}.`] : []), '', 'Este recibo não é documento fiscal.'].join('\n');
export function paymentText(shop: Shop, o: OrderDetail, p: Payment) {
  const missing = dueCents(o, orderTotal(o)) - o.payments.reduce((n, x) => n + signedCents(x), 0);
  return [`*${shop.name}*`, `${p.kind === 'refund' ? 'Devolução' : 'Pagamento'} da ordem ${osNumber(o.id)}, ${formatDate(p.day)}`, deviceName(o), '', `*${money(p.amountCents)}* em ${methodText(p)}`,
    ...(missing > 0 ? [`Falta: ${money(missing)}`] : []), '', 'Este recibo não é documento fiscal.'].join('\n');
}
export const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;

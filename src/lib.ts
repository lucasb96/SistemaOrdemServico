import { useCallback, useEffect, useRef, useState } from 'react';
import { money, type PhotoStage, type QuoteStatus, type Shop, type Status } from '../shared/domain.ts';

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

/** Executa uma ação de cada vez, guardando o erro para exibir. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const running = useRef(false);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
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

/** Lê "1.234,56", "1234.56" ou "R$ 80" em centavos. Devolve null se não for um valor. */
export function parseMoney(input: string): number | null {
  let v = input.replace(/R\$|\s/g, '');
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}

/** Lê um campo de valor do formulário ou mostra o erro nele. */
export function readMoney(values: Record<string, string>, name: string): number {
  const cents = parseMoney(values[name] ?? '');
  if (cents === null) throw new ApiError(0, 'Confira o valor informado.', { [name]: 'Use um valor como 80,00.' });
  return cents;
}

export const osNumber = (id: number) => String(id).padStart(4, '0');
export const deviceName = (o: { deviceType: string; brand: string; model: string }) => [o.brand, o.model].filter(Boolean).join(' ') || o.deviceType;
export const formatDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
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
  return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}?text=${encodeURIComponent(message)}`;
}
export const trackingUrl = (shop: Shop, token: string) => `${shop.publicUrl || location.origin}/acompanhar/${token}`;
/** Mensagem pronta para o WhatsApp. O link só vai junto quando o cliente consegue abri-lo. */
export function orderMessage(shop: Shop, o: { id: number; token: string; status: Status; customerName: string; deviceType: string; brand: string; model: string }) {
  const url = trackingUrl(shop, o.token);
  const reachable = !isLocalUrl(url);
  const [text, link] = o.status === 'awaiting_approval' ? ['O orçamento está pronto e aguarda sua resposta.', 'Veja e responda aqui']
    : o.status === 'ready' ? ['Seu aparelho está pronto para retirada.', 'Detalhes'] : ['Temos novidades sobre o serviço.', 'Acompanhe por aqui'];
  return `Olá, ${o.customerName.split(/\s+/)[0]}! Aqui é da ${shop.name}, sobre a ordem ${osNumber(o.id)} (${deviceName(o)}). ${text}${reachable ? ` ${link}: ${url}` : ''}`;
}
export const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;

/** Chave Pix e código "copia e cola" estático, no padrão BR Code do Banco Central. */

export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'phone', 'email', 'random'] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];
export const PIX_KEY_LABEL: Record<PixKeyType, string> = { cpf: 'CPF', cnpj: 'CNPJ', phone: 'Celular', email: 'E-mail', random: 'Chave aleatória' };

/** Confere os dois dígitos finais de CPF ou CNPJ. O CNPJ pode ter letras, com valor igual ao código ASCII menos 48. */
function checkDigits(value: string, maxWeight: number) {
  for (const size of [value.length - 2, value.length - 1]) {
    let sum = 0;
    for (let i = size - 1, weight = 2; i >= 0; i--, weight = weight === maxWeight ? 2 : weight + 1) sum += (value.charCodeAt(i) - 48) * weight;
    const digit = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (Number(value[size]) !== digit) return false;
  }
  return !/^(.)\1+$/.test(value);
}

/** Devolve a chave no formato registrado no Pix, ou null se não for válida para o tipo. */
export function normalizePixKey(type: PixKeyType, input: string): string | null {
  const v = input.trim();
  switch (type) {
    case 'cpf': { const d = v.replace(/[.\-\s]/g, ''); return /^\d{11}$/.test(d) && checkDigits(d, 11) ? d : null; }
    case 'cnpj': { const d = v.replace(/[.\-/\s]/g, '').toUpperCase(); return /^[A-Z\d]{12}\d{2}$/.test(d) && checkDigits(d, 9) ? d : null; }
    case 'phone': { const d = v.replace(/\D/g, '').replace(/^55(?=\d{11}$)/, ''); return /^[1-9]\d9\d{8}$/.test(d) ? `+55${d}` : null; }
    case 'email': { const e = v.toLowerCase(); return e.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; }
    case 'random': { const r = v.toLowerCase(); return /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(r) ? r : null; }
  }
}
export const pixKeyType = (key: string): PixKeyType =>
  key.startsWith('+') ? 'phone' : key.includes('@') ? 'email' : key.length === 36 ? 'random' : key.length === 14 ? 'cnpj' : 'cpf';

/** CRC-16/CCITT-FALSE, exigido no fim do código. */
export function crc16(text: string) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;
/** Os aplicativos dos bancos leem melhor sem acento, e o padrão limita o tamanho. */
export const pixText = (value: string, max: number) =>
  value.normalize('NFD').replace(/[^A-Za-z0-9 ]/g, (c) => (/\p{M}/u.test(c) ? '' : ' ')).replace(/ +/g, ' ').trim().slice(0, max).trim();

export function pixPayload(v: { key: string; name: string; city: string; cents: number; reference: string }) {
  const code = [
    field('00', '01'), field('26', field('00', 'br.gov.bcb.pix') + field('01', v.key)),
    field('52', '0000'), field('53', '986'), field('54', (v.cents / 100).toFixed(2)), field('58', 'BR'),
    field('59', pixText(v.name, 25) || 'LOJA'), field('60', pixText(v.city, 15)), field('62', field('05', v.reference)), '6304',
  ].join('');
  return code + crc16(code);
}

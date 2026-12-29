/** Código de barras Code 128, lido por qualquer leitor comum. */
const PATTERNS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
  + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 '
  + '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
const START_B = 104, START_C = 105, TO_B = 100, STOP = 106;

/** Símbolos do código, ou null se houver letra que o Code 128 não aceita, como as acentuadas. */
export function code128(text: string): number[] | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null;
  const symbols: number[] = [];
  let rest = text;
  // Só números: dois por símbolo, para a etiqueta ficar menor.
  if (/^\d{2}/.test(text) && /^\d+$/.test(text)) {
    symbols.push(START_C);
    while (rest.length >= 2) { symbols.push(Number(rest.slice(0, 2))); rest = rest.slice(2); }
    if (rest) symbols.push(TO_B);
  } else symbols.push(START_B);
  for (const char of rest) symbols.push(char.charCodeAt(0) - 32);
  symbols.push(symbols.reduce((sum, value, i) => sum + value * Math.max(1, i), 0) % 103, STOP);
  return symbols;
}
/** Barras como [início, largura], em módulos, e a largura total. */
export function bars(symbols: number[]) {
  const list: [number, number][] = [];
  let x = 0;
  for (const symbol of symbols) for (const [i, width] of [...PATTERNS[symbol]!].entries()) { if (i % 2 === 0) list.push([x, Number(width)]); x += Number(width); }
  return { list, width: x };
}
/**
 * Largura de cada módulo em pontos de uma impressora térmica comum (8 por milímetro), para as barras saírem nítidas.
 * Conta dez módulos em branco de cada lado, que o leitor precisa para achar o começo. Abaixo de 2, o leitor pode falhar.
 */
export const moduleDots = (width: number, roomMm: number) => Math.min(3, Math.floor(roomMm * 8 / (width + 20)));
/** Código próprio da loja, no formato EAN-13. Começa com 2, faixa reservada para uso interno, então nunca repete o de um fabricante. */
export function internalCode(id: number) {
  const digits = `2${String(id).padStart(11, '0')}`;
  const sum = [...digits].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
  return digits + ((10 - (sum % 10)) % 10);
}

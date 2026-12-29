/** Cor do sistema. A loja escolhe uma, e daqui saem os tons, sempre escuros o bastante para o texto branco ser lido. */
export const DEFAULT_COLOR = '#0b5d4b';
export const PRESET_COLORS = [
  ['Verde', DEFAULT_COLOR], ['Azul', '#1d4f91'], ['Petróleo', '#0e5a6b'], ['Roxo', '#5b3a94'],
  ['Vinho', '#8a2342'], ['Rosa', '#a62a6e'], ['Terracota', '#9a4a1c'], ['Grafite', '#3c4650'],
] as const;
export const isColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

type Rgb = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, amount: number) => a.map((v, i) => v + (b[i]! - v) * amount) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contraste da WCAG entre duas cores, de 1 a 21. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
function darkenTo(color: Rgb, minimum: number) {
  let amount = 0;
  while (amount < 1 && contrast(toHex(mix(color, BLACK, amount)), '#ffffff') < minimum) amount += 0.02;
  return mix(color, BLACK, amount);
}

export function themeColors(color: string) {
  const base = parse(isColor(color) ? color : DEFAULT_COLOR);
  const primary = darkenTo(base, 5.5);
  return {
    primary: toHex(primary), 'primary-dark': toHex(darkenTo(mix(primary, BLACK, 0.22), 9)),
    'primary-soft': toHex(mix(primary, WHITE, 0.88)), bg: toHex(mix(primary, WHITE, 0.94)), line: toHex(mix(primary, [214, 218, 220], 0.88)),
  };
}

import { isColor, themeColors } from '../shared/theme.ts';

const KEY = 'cor';
/** Aplica a cor da loja em toda a interface e a guarda, para a próxima abertura já começar com ela. */
export function applyTheme(color: string, remember = true) {
  const colors = themeColors(color);
  for (const [name, value] of Object.entries(colors)) document.documentElement.style.setProperty(`--${name}`, value);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', colors['primary-dark']);
  if (remember) try { localStorage.setItem(KEY, color); } catch { /* navegador sem armazenamento */ }
}
export function restoreTheme() {
  try { const color = localStorage.getItem(KEY); if (color && isColor(color)) applyTheme(color, false); } catch { /* idem */ }
}

import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Shop } from '../../shared/domain.ts';
import { DEFAULT_COLOR, PRESET_COLORS, themeColors } from '../../shared/theme.ts';
import { useSession } from '../App.tsx';
import { api, useAction } from '../lib.ts';
import { applyTheme } from '../theme.ts';
import { Alert } from '../ui.tsx';
import { Logo } from './Logo.tsx';

export const Appearance = () => <><Logo /><ThemeColor /></>;
function ThemeColor() {
  const { shop, reload } = useSession();
  const { busy, error, run } = useAction();
  const [color, setColor] = useState(shop.themeColor);
  // A escolha aparece na hora; sair sem salvar volta à cor da loja.
  useEffect(() => { applyTheme(color, false); return () => applyTheme(shop.themeColor, false); }, [color, shop.themeColor]);
  const preset = PRESET_COLORS.some(([, c]) => c === color);
  const adjusted = themeColors(color).primary !== color;
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api<Shop>('PUT', '/admin/theme', { color }); await reload(); }, 'Cor salva'); }}>
      <h2>Cor do sistema</h2>
      <p className="muted">Vale para todos os funcionários e para a página que o cliente acompanha. A escolha já aparece aqui; salve para aplicar.</p>
      <fieldset><legend className="sr-only">Cores prontas</legend><div className="swatches">{PRESET_COLORS.map(([name, value]) => (
        <label key={value}><input type="radio" name="color" checked={color === value} onChange={() => setColor(value)} /><span><i style={{ background: value }}><Check aria-hidden /></i>{name}</span></label>))}</div></fieldset>
      <div className="field"><label htmlFor="custom-color">Outra cor</label><input id="custom-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        <small>{!preset && adjusted ? 'Esta cor é clara demais para o texto branco, então o sistema usa um tom mais escuro dela.' : 'Use a cor da sua marca.'}</small></div>
      <Alert error={error} />
      <div className="actions"><button className="btn primary" disabled={busy || color === shop.themeColor}>Salvar cor</button>
        {color !== shop.themeColor && <button type="button" className="btn" onClick={() => setColor(shop.themeColor)}>Desfazer</button>}
        {color !== DEFAULT_COLOR && color === shop.themeColor && <button type="button" className="btn quiet" onClick={() => setColor(DEFAULT_COLOR)}>Voltar ao verde original</button>}</div>
    </form>
  );
}

import { Copy } from 'lucide-react';
import { useRef, useState } from 'react';
import { encode } from 'uqr';
import { money } from './lib.ts';

export function Qr({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 4 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${size}v${size}H0z`} /><path fill="#000" d={path} /></svg>;
}

export function PixBox({ code, cents }: { code: string; cents: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  return (
    <div className="pix">
      <Qr text={code} label={`QR Code Pix de ${money(cents)}`} />
      <div className="stack">
        <p>Valor: <strong>{money(cents)}</strong></p>
        <div className="field"><label htmlFor="pix-code">Pix copia e cola</label><input id="pix-code" ref={input} readOnly value={code} onFocus={(e) => e.target.select()} /></div>
        <div className="actions"><button type="button" className="btn primary" onClick={async () => {
          // Sem HTTPS o navegador não libera a cópia automática, então deixa o código selecionado.
          try { await navigator.clipboard.writeText(code); setStatus('Código copiado'); } catch { input.current?.select(); setStatus('Código selecionado. Use a opção de copiar do aparelho.'); }
        }}><Copy aria-hidden />Copiar código</button></div>
        <span className="muted" role="status">{status}</span>
      </div>
    </div>
  );
}

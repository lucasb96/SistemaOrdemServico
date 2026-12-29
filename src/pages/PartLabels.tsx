import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { bars, code128, moduleDots } from '../../shared/barcode.ts';
import { money, type Part } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, useAction, useGet } from '../lib.ts';
import { Alert, Loading } from '../ui.tsx';

const SIZES = { '60x40': 'Etiqueta de 60 × 40 mm', '50x30': 'Etiqueta de 50 × 30 mm', '40x25': 'Etiqueta de 40 × 25 mm', folha: 'Folha A4 com 21 etiquetas de 63,5 × 38,1 mm' } as const;
type Size = keyof typeof SIZES;
const STORED = 'bancada-etiqueta-produto';
const PER_SHEET = 21;
const LIMIT = 500;

/** Milímetros livres para as barras, sem as margens da etiqueta. */
const room = (labelWidth: number) => labelWidth - 4;

function Barcode({ text, labelWidth }: { text: string; labelWidth: number }) {
  const symbols = code128(text);
  if (!symbols) return null;
  const { list, width } = bars(symbols);
  const dots = moduleDots(width, room(labelWidth));
  return <svg className="barcode" style={{ width: dots >= 2 ? `${dots * (width + 20) / 8}mm` : '100%' }} role="img" aria-label={`Código de barras ${text}`} viewBox={`-10 0 ${width + 20} 10`} preserveAspectRatio="none" shapeRendering="crispEdges"><path fill="#000" d={list.map(([x, w]) => `M${x} 0h${w}v10h-${w}z`).join('')} /></svg>;
}

export function PartLabels() {
  const { shop, can } = useSession();
  const { data, error, reload } = useGet<Part[]>('/parts');
  const { busy, error: failed, run } = useAction();
  const [size, setSize] = useState<Size>(() => { const s = localStorage.getItem(STORED); return s && s in SIZES ? s as Size : '50x30'; });
  const [price, setPrice] = useState(true);
  const [term, setTerm] = useState('');
  const [skip, setSkip] = useState('0');
  const [copies, setCopies] = useState<Record<number, string>>({});
  if (!data) return <Loading error={error} retry={reload} />;
  const active = data.filter((p) => p.active);
  const amount = (p: Part) => (/^\d{1,3}$/.test(copies[p.id] ?? '') ? Number(copies[p.id]) : 0);
  const chosen = active.filter((p) => amount(p) > 0);
  const total = chosen.reduce((n, p) => n + amount(p), 0);
  const uncoded = chosen.filter((p) => !p.sku);
  const unreadable = chosen.filter((p) => p.sku && !code128(p.sku));
  const sheet = size === 'folha';
  const [width, height] = sheet ? [63.5, 38.1] : size.split('x').map(Number) as [number, number];
  const tooLong = chosen.filter((p) => { const symbols = code128(p.sku); return symbols && moduleDots(bars(symbols).width, room(width)) < 2; });
  const blank = sheet ? Math.min(PER_SHEET - 1, Number(skip) || 0) : 0;
  const labels: (Part | null)[] = total > LIMIT ? [] : [...Array.from({ length: blank }, () => null), ...chosen.flatMap((p) => Array.from({ length: amount(p) }, () => p))];
  const pages = Array.from({ length: Math.ceil(labels.length / (sheet ? PER_SHEET : 1)) }, (_, i) => labels.slice(i * (sheet ? PER_SHEET : 1), (i + 1) * (sheet ? PER_SHEET : 1)));
  const shown = active.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <div className="label-page">
      <style>{sheet ? '@page { size: A4; margin: 15mm 7.2mm; }' : `@page { size: ${width}mm ${height}mm; margin: 0; }`}</style>
      <div className="stack no-print">
        <div className="split"><h1>Etiquetas de produtos</h1><div className="actions"><Link className="btn" to="/estoque">Voltar</Link><button className="btn primary" disabled={!total || total > LIMIT} onClick={() => window.print()}>Imprimir{total > 0 && ` ${total} ${total === 1 ? 'etiqueta' : 'etiquetas'}`}</button></div></div>
        <div className="grid"><div className="field"><label htmlFor="size">Tamanho</label><select id="size" value={size} onChange={(e) => { setSize(e.target.value as Size); localStorage.setItem(STORED, e.target.value); }}>{Object.entries(SIZES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          {sheet && <div className="field"><label htmlFor="skip">Etiquetas já usadas na folha</label><input id="skip" type="number" min={0} max={PER_SHEET - 1} value={skip} onChange={(e) => setSkip(e.target.value)} /></div>}</div>
        <label className="check"><input type="checkbox" checked={price} onChange={(e) => setPrice(e.target.checked)} />Mostrar o preço</label>
        {total > LIMIT && <p className="field-error" role="status">Imprima até {LIMIT} etiquetas por vez.</p>}
        {uncoded.length > 0 && <div className="note split"><p>{uncoded.length === 1 ? `${uncoded[0]!.name} não tem código de barras.` : `${uncoded.length} produtos não têm código de barras.`} {can('stock') ? 'O sistema pode criar um código da loja, que funciona na venda e na contagem.' : 'Quem cuida do estoque pode criar um.'}</p>{can('stock') && <button className="btn" disabled={busy} onClick={() => void run(async () => { await api('POST', '/parts/codes', { ids: uncoded.map((p) => p.id) }); await reload(); }, 'Códigos criados')}>Criar {uncoded.length === 1 ? 'código' : 'códigos'}</button>}</div>}
        {unreadable.length > 0 && <p className="note">Sem barras, porque o código tem acento ou símbolo: {unreadable.map((p) => p.name).join(', ')}.</p>}
        {tooLong.length > 0 && <p className="note">Código longo demais para este tamanho, e o leitor pode não ler: {tooLong.map((p) => p.name).join(', ')}. Escolha uma etiqueta maior.</p>}
        <Alert error={failed} />
        <div className="split"><div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar produtos" placeholder="Nome ou código" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
          <div className="actions"><button className="btn quiet" onClick={() => setCopies({ ...copies, ...Object.fromEntries(shown.map((p) => [p.id, String(Math.min(999, Math.max(0, p.quantity)))])) })}>Uma por unidade em estoque</button>{total > 0 && <button className="btn quiet" onClick={() => setCopies({})}>Limpar</button>}</div></div>
        {shown.length ? <ul className="card team label-list">{shown.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>{[p.sku || 'sem código', money(p.priceCents), `${p.quantity} em estoque`].join(', ')}</small></div><input className="short" type="number" min={0} max={999} placeholder="0" aria-label={`Etiquetas de ${p.name}`} value={copies[p.id] ?? ''} onChange={(e) => setCopies({ ...copies, [p.id]: e.target.value })} /></li>)}</ul> : <p className="muted">Nenhum produto encontrado.</p>}
        {pages.length > 0 && <h2>Como vai sair</h2>}
      </div>
      <div className="label-run">{pages.map((page, i) => <div key={i} className={`${sheet ? 'label-sheet' : ''}${i >= (sheet ? 1 : 3) ? ' only-print' : ''}`}>{page.map((p, j) => <div key={j} className="label product-label" style={{ width: `${width}mm`, height: `${height}mm` }}>{p && <>
        <span className="shop">{shop.name}</span><b>{p.name}</b>{price && <strong>{money(p.priceCents)}</strong>}<Barcode text={p.sku} labelWidth={width} />{p.sku && <span className="code">{p.sku}</span>}</>}</div>)}</div>)}</div>
      {pages.length > (sheet ? 1 : 3) && <p className="muted no-print">Mostrando só o começo. Todas saem na impressão.</p>}
    </div>
  );
}

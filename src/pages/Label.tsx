import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { NetworkStatus, OrderDetail } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { deviceName, formatDate, isLocalUrl, osNumber, useGet } from '../lib.ts';
import { Qr } from '../Qr.tsx';
import { Loading } from '../ui.tsx';

const SIZES = { '60x40': 'Etiqueta de 60 × 40 mm', '50x30': 'Etiqueta de 50 × 30 mm', folha: 'Folha comum, para recortar' } as const;
type Size = keyof typeof SIZES;
const STORED = 'bancada-etiqueta';

export function Label() {
  const { id } = useParams();
  const { shop, user } = useSession();
  const { data: o, error, reload } = useGet<OrderDetail>(`/orders/${id}`);
  const network = useGet<NetworkStatus | null>('/network');
  const [size, setSize] = useState<Size>(() => { const s = localStorage.getItem(STORED); return s && s in SIZES ? s as Size : '60x40'; });
  if (!o || network.data === undefined) return <Loading error={error ?? network.error} retry={() => { void reload(); void network.reload(); }} />;
  const base = shop.publicUrl || network.data?.url || (isLocalUrl(location.origin) ? '' : location.origin);
  const [width, height] = size === 'folha' ? [60, 40] : size.split('x').map(Number) as [number, number];
  return (
    <div className="label-page">
      <style>{size === 'folha' ? '@page { size: auto; margin: 10mm; }' : `@page { size: ${width}mm ${height}mm; margin: 0; }`}</style>
      <div className="stack no-print">
        <div className="actions"><Link className="btn" to={`/ordens/${o.id}`}>Voltar</Link><button className="btn primary" onClick={() => window.print()}>Imprimir etiqueta</button></div>
        <div className="field half"><label htmlFor="size">Tamanho</label><select id="size" value={size} onChange={(e) => { setSize(e.target.value as Size); localStorage.setItem(STORED, e.target.value); }}>
          {Object.entries(SIZES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        {base ? <p className="muted wrap">O QR Code abre esta ordem para quem tem acesso ao sistema: {base}/ordens/{o.id}</p>
          : <p className="note">A etiqueta sai sem QR Code, porque o celular ainda não alcança este computador. {user.role === 'admin' ? <>Ligue o acesso pela rede em <Link to="/ajustes">Ajustes</Link>.</> : 'Peça a um administrador para ligar o acesso pela rede em Ajustes.'}</p>}
      </div>
      <div className={size === 'folha' ? 'label label-cut' : 'label'} style={{ width: `${width}mm`, height: `${height}mm` }}>
        <div className="label-text"><span>{shop.name}</span><strong>{osNumber(o.id)}</strong><b>{deviceName(o)}</b><span>{o.customer.name.split(/\s+/)[0]}, {formatDate(o.createdAt)}</span></div>
        {base && <Qr text={`${base}/ordens/${o.id}`} label={`QR Code da ordem ${osNumber(o.id)}`} />}
      </div>
    </div>
  );
}

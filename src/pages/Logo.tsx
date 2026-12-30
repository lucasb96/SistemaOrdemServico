import { ImageUp } from 'lucide-react';
import { useState } from 'react';
import { logoUrl } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, ApiError, useAction } from '../lib.ts';
import { Alert } from '../ui.tsx';

const LIMIT = 230_000;
/** Reduz a imagem para PNG até caber no limite do servidor, mantendo o fundo transparente. */
async function preparePng(file: Blob): Promise<string> {
  const image = await createImageBitmap(file).catch(() => { throw new ApiError(0, 'Não foi possível ler a imagem. Use um arquivo PNG ou JPG.'); });
  const canvas = document.createElement('canvas');
  try {
    for (let scale = Math.min(1, 720 / image.width, 320 / image.height); scale * image.width >= 40; scale *= 0.75) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/png');
      if (url.length <= LIMIT) return url;
    }
  } finally { image.close(); }
  throw new ApiError(0, 'A imagem ficou grande demais. Use uma mais simples.');
}

export function Logo() {
  const { shop, reload } = useSession();
  const { busy, error, run } = useAction();
  const [key, setKey] = useState(0);
  return (
    <section className="card stack">
      <h2>Logo da loja</h2>
      <p className="muted">Sai na ordem impressa, no laudo, nos termos, nos recibos e na página que o cliente acompanha. Uma imagem horizontal com fundo branco ou transparente fica melhor.</p>
      {shop.logo ? <div className="logo-preview"><img src={logoUrl(shop)} alt={`Logo da ${shop.name}`} /></div> : <p>Sem logo. Os impressos usam só o nome da loja.</p>}
      <Alert error={error} />
      <div className="actions"><div className="picker"><input id="logo-file" key={key} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void run(async () => { await api('PUT', '/admin/logo', { image: await preparePng(file) }); await reload(); }, 'Logo salva').then(() => setKey((n) => n + 1));
      }} /><label htmlFor="logo-file" className={shop.logo ? 'btn' : 'btn primary'}><ImageUp aria-hidden />{shop.logo ? 'Trocar logo' : 'Escolher imagem'}</label></div>
        {shop.logo && <button type="button" className="btn" disabled={busy} onClick={() => { if (confirm('Tirar a logo dos impressos?')) void run(async () => { await api('DELETE', '/admin/logo'); await reload(); }, 'Logo retirada'); }}>Tirar logo</button>}</div>
    </section>
  );
}

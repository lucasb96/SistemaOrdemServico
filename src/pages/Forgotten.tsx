import { PackageCheck } from 'lucide-react';
import { Link } from 'react-router';
import { FORGOTTEN_DAYS, type ForgottenOrder } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { ago, daysSince, deviceName, useGet } from '../lib.ts';
import { Empty, Loading, PageHead, Tag, WhatsApp } from '../ui.tsx';

const RANGES = [[90, Infinity, 'Há 90 dias ou mais'], [60, 90, 'De 60 a 89 dias'], [FORGOTTEN_DAYS, 60, `De ${FORGOTTEN_DAYS} a 59 dias`]] as const;

export function Forgotten() {
  const { shop } = useSession();
  const { data, error, reload } = useGet<ForgottenOrder[]>('/forgotten');
  return (
    <>
      <PageHead title="Aparelhos esquecidos" subtitle={`Prontos há ${FORGOTTEN_DAYS} dias ou mais e ainda na loja.`} />
      {!data ? <Loading error={error} retry={reload} /> : !data.length ? <Empty icon={<PackageCheck />}><p>Nenhum aparelho esquecido. Quando um passar de {FORGOTTEN_DAYS} dias pronto, ele aparece aqui.</p></Empty> : <>
        {RANGES.map(([from, to, title]) => ({ title, orders: data.filter((o) => { const days = daysSince(o.since); return days >= from && days < to; }) })).filter((g) => g.orders.length).map(({ title, orders }) => (
          <section key={title} className="card stack"><div className="split"><h2>{title}</h2><strong className="total">{orders.length}</strong></div>
            <ul className="team balances">{orders.map((o) => (
              <li key={o.id}><Link className="plain" to={`/ordens/${o.id}`}><Tag id={o.id} /></Link>
                <div><Link className="plain" to={`/ordens/${o.id}`}><strong>{deviceName(o)}</strong></Link><small>{o.customerName}, {o.customerPhone}</small>
                  <small>Pronto {ago(o.since)}. {o.lastNotice ? `${o.notices === 1 ? '1 aviso' : `${o.notices} avisos`}, o último ${ago(o.lastNotice)}` : 'Nenhum aviso ainda'}</small></div>
                <WhatsApp shop={shop} order={o} kind="forgotten" days={daysSince(o.since)} label="Avisar" name={`Avisar ${o.customerName} no WhatsApp`} primary={!o.notices} onSent={() => void reload()} /></li>
            ))}</ul></section>
        ))}
        <p className="muted">O aviso é contado quando a conversa é aberta por aqui. O texto pode ser mudado em Ajustes, Mensagens.</p>
      </>}
    </>
  );
}

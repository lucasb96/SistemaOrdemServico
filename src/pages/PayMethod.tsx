import { cardFee, MAX_CARD_INSTALLMENTS, type Method, METHOD_LABEL, METHODS, money, splitCents } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';

export interface Pay { method: Method; installments: number }
export const CASH: Pay = { method: 'cash', installments: 1 };

/** Forma de pagamento. No crédito, pergunta as parcelas e mostra quanto a loja recebe. */
export function PayMethod({ id, value, cents, onChange, label = 'Forma', only }: { id: string; value: Pay; cents: number; onChange: (pay: Pay) => void; label?: string; only?: Method[] }) {
  const { shop } = useSession();
  const fee = cardFee(shop, value.method, cents, value.installments);
  return (
    <div className="field"><label htmlFor={id}>{label}</label>
      <div className="pay-method"><select id={id} value={value.method} onChange={(e) => onChange({ method: e.target.value as Method, installments: 1 })}>{(only ?? METHODS).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
        {value.method === 'credit' && <select aria-label="Parcelas no cartão" value={value.installments} onChange={(e) => onChange({ ...value, installments: Number(e.target.value) })}>
          {Array.from({ length: MAX_CARD_INSTALLMENTS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? 'À vista' : `${n}x${cents ? ` de ${money(splitCents(cents, n)[1]!)}` : ''}`}</option>)}</select>}</div>
      {fee > 0 && <small>Taxa de {money(fee)}, a loja recebe {money(cents - fee)}</small>}
    </div>
  );
}

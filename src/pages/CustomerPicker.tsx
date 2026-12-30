import { useEffect, useState } from 'react';
import { type Customer, phoneKey } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api } from '../lib.ts';
import { Field } from '../ui.tsx';

/** Escolhe um cliente do cadastro ou preenche `name`, `phone` e `samePhone` no formulário em volta. */
export function CustomerPicker({ value, preset, error, onPick, askSource = false }: { askSource?: boolean; value: Customer | null; preset?: { name: string; phone: string } | undefined; error: Parameters<typeof Field>[0]['error']; onPick: (c: Customer | null) => void }) {
  if (!value) return <Search preset={preset} error={error} onPick={onPick} askSource={askSource} />;
  return <div className="picked"><div><strong>{value.name}</strong><small>{value.phone}</small></div><button type="button" className="btn" onClick={() => onPick(null)}>Trocar</button></div>;
}
export const customerBody = (customer: Customer | null, values: Record<string, string>) =>
  (customer ? { customerId: customer.id } : { customer: { name: values.name, phone: values.phone, source: values.source ?? '' }, samePhone: values.samePhone === 'on' });

export function SourceSelect({ sources, value = '' }: { sources: string[]; value?: string }) {
  return <div className="field"><label htmlFor="source">Como conheceu a loja</label><select id="source" name="source" defaultValue={value}><option value="">Não perguntei</option>{(value && !sources.includes(value) ? [value, ...sources] : sources).map((s) => <option key={s}>{s}</option>)}</select></div>;
}
function Search({ preset, error, onPick, askSource }: { askSource: boolean; preset?: { name: string; phone: string } | undefined; error: Parameters<typeof Field>[0]['error']; onPick: (c: Customer) => void }) {
  const { shop } = useSession();
  const [name, setName] = useState(preset?.name ?? '');
  const [phone, setPhone] = useState(preset?.phone ?? '');
  const [owners, setOwners] = useState<Pick<Customer, 'id' | 'name' | 'phone'>[]>([]);
  const [matches, setMatches] = useState<Customer[]>([]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = name.trim().length < 2 ? [] : await api<Customer[]>('GET', `/customers?q=${encodeURIComponent(name.trim())}`).catch(() => []);
      if (current) setMatches(found.slice(0, 5));
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [name]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = phoneKey(phone).length < 10 ? [] : await api<typeof owners>('GET', `/customers/by-phone?phone=${encodeURIComponent(phone)}`).catch(() => []);
      if (current) setOwners(found);
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [phone]);
  const pick = async (id: number) => { const found = await api<{ customer: Customer }>('GET', `/customers/${id}`).catch(() => null); if (found) onPick(found.customer); };
  return (
    <>
      <div className="grid">
        <Field label="Nome" name="name" required maxLength={120} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
          hint="Clientes já cadastrados aparecem abaixo" error={error} errorKey="customer.name" />
        <Field label="Telefone com DDD" name="phone" type="tel" required maxLength={30} autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} error={error} errorKey="customer.phone" />
        {askSource && shop.sources.length > 0 && <SourceSelect sources={shop.sources} />}
      </div>
      {owners.length > 0 && <div className="note stack tight" role="status"><p>Este telefone já está cadastrado. É a mesma pessoa?</p>
        <div className="actions">{owners.slice(0, 5).map((c) => <button key={c.id} type="button" className="btn" onClick={() => void pick(c.id)}>Usar o cadastro de {c.name}</button>)}</div>
        <label className="check"><input type="checkbox" name="samePhone" />Não, é outra pessoa com o mesmo telefone</label></div>}
      {matches.length > 0 && <ul className="matches" aria-label="Clientes encontrados">{matches.map((c) => (
        <li key={c.id}><button type="button" onClick={() => onPick(c)}><strong>{c.name}</strong> {c.phone}</button></li>
      ))}</ul>}
    </>
  );
}

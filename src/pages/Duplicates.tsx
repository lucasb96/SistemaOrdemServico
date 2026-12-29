import { UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Customer } from '../../shared/domain.ts';
import { api, useAction, useGet } from '../lib.ts';
import { Alert, Empty, Loading, PageHead } from '../ui.tsx';
import { AdminOnly } from './Finance.tsx';

type Copy = Pick<Customer, 'id' | 'name' | 'phone'> & { orders: number };
const count = (n: number) => (n === 1 ? '1 ordem' : `${n} ordens`);

export const Duplicates = () => <AdminOnly><DuplicatesPage /></AdminOnly>;
function DuplicatesPage() {
  const { data, error, reload } = useGet<Copy[][]>('/customers/duplicates');
  return (
    <>
      <PageHead title="Cadastros repetidos" subtitle="Clientes diferentes com o mesmo telefone. Junte só quando for a mesma pessoa."><Link className="btn" to="/clientes">Voltar a Clientes</Link></PageHead>
      {!data ? <Loading error={error} retry={reload} /> : data.length ? data.map((group) => <Group key={group.map((c) => c.id).join()} group={group} onDone={reload} />)
        : <Empty icon={<UsersRound />}><p>Nenhum telefone repetido.</p></Empty>}
    </>
  );
}

function Group({ group, onDone }: { group: Copy[]; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [keep, setKeep] = useState(() => [...group].sort((a, b) => b.orders - a.orders)[0]!.id);
  const kept = group.find((c) => c.id === keep)!;
  return (
    <section className="card stack"><h2>{kept.phone}</h2>
      <ul className="team">{group.map((c) => (
        <li key={c.id}><div><Link to={`/clientes/${c.id}`}><strong>{c.name}</strong></Link><small>{c.phone}, {count(c.orders)}</small></div>
          {c.id === keep ? <span className="status s-ready">Cadastro que fica</span> : <div className="actions">
            <button className="btn quiet" onClick={() => setKeep(c.id)}>Ficar com este</button>
            <button className="btn" disabled={busy} aria-label={`Juntar ${c.name} a ${kept.name}`} onClick={() => {
              if (confirm(`Juntar ${c.name} a ${kept.name}? ${c.orders ? `${count(c.orders)} ${c.orders === 1 ? 'passa' : 'passam'} para ${kept.name} e o` : 'O'} cadastro de ${c.name} deixa de existir. Isso não pode ser desfeito.`))
                void run(async () => { await api('POST', '/admin/customers/merge', { keep, remove: c.id }); await onDone(); }, 'Cadastros juntados');
            }}>Juntar ao que fica</button></div>}</li>
      ))}</ul>
      <Alert error={error} /></section>
  );
}

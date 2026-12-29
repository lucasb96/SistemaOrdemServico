import { Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Customer, OrderSummary, Sale } from '../../shared/domain.ts';
import { useSession } from '../App.tsx';
import { api, formValues, useAction, useGet } from '../lib.ts';
import { Alert, Area, Empty, Field, Loading, PageHead } from '../ui.tsx';
import { OrderTable } from './Orders.tsx';
import { SaleRows } from './Sale.tsx';

export function Customers() {
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const timer = setTimeout(() => setQ(term.trim()), 250); return () => clearTimeout(timer); }, [term]);
  const { user } = useSession();
  const repeated = useGet<unknown[]>('/customers/duplicates').data?.length ?? 0;
  const { data, error, reload } = useGet<Customer[]>(`/customers?q=${encodeURIComponent(q)}`);
  return (
    <>
      <PageHead title="Clientes">{user.role === 'admin' && repeated > 0 && <Link className="btn" to="/clientes/repetidos">Telefones repetidos <b>{repeated}</b></Link>}</PageHead>
      <div className="search"><Search aria-hidden /><input type="search" aria-label="Buscar clientes" placeholder="Nome ou telefone" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
      {!data ? <Loading error={error} retry={reload} /> : data.length ? (
        <ul className="list">{data.map((c) => <li key={c.id}><Link to={`/clientes/${c.id}`}><strong>{c.name}</strong><span>{c.phone}</span></Link></li>)}</ul>
      ) : <Empty icon={<Users />}><p>{q ? `Nenhum cliente encontrado para “${q}”.` : 'Os clientes são cadastrados ao abrir uma ordem.'}</p>{!q && <Link className="btn" to="/ordens/nova">Nova ordem</Link>}</Empty>}
      {data?.length === 100 && <p className="muted">Mostrando os primeiros 100. Use a busca para encontrar os demais.</p>}
    </>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useGet<{ customer: Customer; orders: OrderSummary[]; sales: Sale[] }>(`/customers/${id}`);
  const action = useAction();
  if (!data || loading) return <Loading error={error} retry={reload} />;
  const c = data.customer;
  return (
    <>
      <div className="page-head"><h1>{c.name}</h1><Link className="btn primary" to={`/ordens/nova?cliente=${c.id}`}>Nova ordem</Link></div>
      <form className="card stack" onSubmit={(e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        void action.run(async () => { await api('PUT', `/customers/${id}`, values); await reload(); }, 'Alterações salvas');
      }}>
        <div className="grid">
          <Field label="Nome" name="name" required maxLength={120} defaultValue={c.name} error={action.error} />
          <Field label="Telefone com DDD" name="phone" type="tel" required maxLength={30} defaultValue={c.phone} error={action.error} />
          <Field label="E-mail" name="email" type="email" defaultValue={c.email} error={action.error} />
          <Field label="CPF ou CNPJ" name="document" maxLength={30} defaultValue={c.document} error={action.error} />
        </div>
        <Area label="Observações" name="notes" maxLength={1000} defaultValue={c.notes} error={action.error} />
        <Alert error={action.error} />
        <div><button className="btn primary" disabled={action.busy}>Salvar</button></div>
      </form>
      <h2>Ordens deste cliente</h2>
      {data.orders.length ? <OrderTable orders={data.orders} /> : <p className="muted">Nenhuma ordem ainda.</p>}
      {data.sales.length > 0 && <><h2>Compras no balcão</h2><SaleRows sales={data.sales} /></>}
    </>
  );
}

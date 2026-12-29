import { Banknote, Boxes, ChartNoAxesColumn, ClipboardList, IdCard, LayoutDashboard, LogOut, Maximize2, Minus, Settings as Gear, ShoppingBag, Users, Wallet, Wrench, X } from 'lucide-react';
import { createContext, useContext, useEffect } from 'react';
import { Link, NavLink, Outlet, Route, Routes } from 'react-router';
import type { Session, Shop, User } from '../shared/domain.ts';
import { api, useAction, useGet } from './lib.ts';
import { Auth } from './pages/Auth.tsx';
import { Balances } from './pages/Balances.tsx';
import { CustomerDetail, Customers } from './pages/Customers.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Cash, Reports } from './pages/Finance.tsx';
import { Label } from './pages/Label.tsx';
import { NewOrder } from './pages/NewOrder.tsx';
import { Order } from './pages/Order.tsx';
import { Orders } from './pages/Orders.tsx';
import { Print } from './pages/Print.tsx';
import { Sales } from './pages/Sales.tsx';
import { Services } from './pages/Services.tsx';
import { Settings } from './pages/Settings.tsx';
import { Sign } from './pages/Sign.tsx';
import { Stock } from './pages/Stock.tsx';
import { Team } from './pages/Team.tsx';
import { Track } from './pages/Track.tsx';
import { program } from './program.ts';
import { Loading } from './ui.tsx';

interface AppSession { user: User; shop: Shop; needsRecovery: boolean; reload: () => Promise<void> }
const SessionContext = createContext<AppSession | null>(null);
export const useSession = () => useContext(SessionContext)!;

export function App() {
  return (
    <Routes>
      <Route path="/acompanhar/:token" element={<Track />} />
      <Route element={<Staff />}>
        <Route path="/ordens/:id/imprimir" element={<Print />} />
        <Route path="/ordens/:id/etiqueta" element={<Label />} />
        <Route path="/ordens/:id/assinar/:etapa" element={<Sign />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="/ordens" element={<Orders />} />
          <Route path="/vendas" element={<Sales />} />
          <Route path="/receber" element={<Balances />} />
          <Route path="/servicos" element={<Services />} />
          <Route path="/ordens/nova" element={<NewOrder />} />
          <Route path="/ordens/:id" element={<Order />} />
          <Route path="/clientes" element={<Customers />} />
          <Route path="/clientes/:id" element={<CustomerDetail />} />
          <Route path="/estoque" element={<Stock />} />
          <Route path="/caixa" element={<Cash />} />
          <Route path="/relatorios" element={<Reports />} />
          <Route path="/funcionarios" element={<Team />} />
          <Route path="/ajustes" element={<Settings />} />
          <Route path="*" element={<div className="empty"><p>Página não encontrada.</p><Link className="btn" to="/ordens">Ver ordens</Link></div>} />
        </Route>
      </Route>
    </Routes>
  );
}

function Staff() {
  const { data, error, reload } = useGet<Session>('/session');
  useEffect(() => {
    const expired = () => void reload();
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [reload]);
  if (!data) return <Loading error={error} retry={reload} />;
  if (!data.user) return <><Auth setup={data.needsSetup} shopName={data.shop.name} onDone={reload} /><div className="window-corner"><WindowControls /></div></>;
  return <SessionContext value={{ user: data.user, shop: data.shop, needsRecovery: data.needsRecovery, reload }}><Outlet /></SessionContext>;
}

/** Em tela cheia a janela não tem barra de título, então os botões dela ficam aqui. Só aparece no programa instalado. */
function WindowControls() {
  if (!program) return null;
  const { send } = program;
  return (
    <div className="window-controls" role="group" aria-label="Janela">
      <button className="icon-btn" aria-label="Minimizar" title="Minimizar" onClick={() => send('minimizar')}><Minus aria-hidden /></button>
      <button className="icon-btn" aria-label="Tela cheia" title="Entrar ou sair da tela cheia (F11)" onClick={() => send('tela-cheia')}><Maximize2 aria-hidden /></button>
      <button className="icon-btn" aria-label="Fechar o Bancada" title="Fechar o Bancada" onClick={() => { if (confirm('Fechar o Bancada? Os celulares da loja também perdem o acesso.')) send('fechar'); }}><X aria-hidden /></button>
    </div>
  );
}

function Layout() {
  const { shop, user, reload } = useSession();
  const { busy, run } = useAction();
  return (
    <div className="shell">
      <a className="skip" href="#conteudo">Ir para o conteúdo</a>
      <header className="sidebar">
        <Link to="/" className="brand">{shop.name}</Link>
        <nav aria-label="Principal">
          <NavLink to="/" end><LayoutDashboard aria-hidden />Painel</NavLink>
          <NavLink to="/ordens"><ClipboardList aria-hidden />Ordens</NavLink>
          <NavLink to="/vendas"><ShoppingBag aria-hidden />Vendas</NavLink>
          <NavLink to="/receber"><Banknote aria-hidden />A receber</NavLink>
          <NavLink to="/clientes"><Users aria-hidden />Clientes</NavLink>
          <NavLink to="/estoque"><Boxes aria-hidden />Estoque</NavLink>
          <NavLink to="/servicos"><Wrench aria-hidden />Serviços</NavLink>
          {user.role === 'admin' && <>
            <NavLink to="/caixa"><Wallet aria-hidden />Caixa</NavLink>
            <NavLink to="/relatorios"><ChartNoAxesColumn aria-hidden />Relatórios</NavLink>
            <NavLink to="/funcionarios"><IdCard aria-hidden />Funcionários</NavLink>
          </>}
          <NavLink to="/ajustes"><Gear aria-hidden />Ajustes</NavLink>
        </nav>
        <div className="account">
          <span>{user.name}</span>
          <button className="icon-btn" aria-label="Sair" title="Sair" disabled={busy}
            onClick={() => run(async () => { await api('POST', '/logout'); await reload(); })}><LogOut aria-hidden /></button>
        </div>
        <WindowControls />
      </header>
      <main id="conteudo" tabIndex={-1}><Outlet /></main>
    </div>
  );
}

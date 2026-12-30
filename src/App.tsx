import { Banknote, BellRing, Boxes, Building2, CalendarClock, CalendarDays, ChartNoAxesColumn, CirclePlus, ClipboardList, IdCard, LayoutDashboard, LogOut, type LucideIcon, Maximize2, Menu, MessageCircleQuestion, Minus, Plus, Replace, Settings as Gear, ShoppingBag, ShoppingCart, Smartphone, Users, Wallet, Wrench, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { can, type Permission, ROLE_LABEL, type Session, type Shop, type User } from '../shared/domain.ts';
import { api, useAction, useGet } from './lib.ts';
import { Agenda } from './pages/Agenda.tsx';
import { Auth } from './pages/Auth.tsx';
import { Board } from './pages/Board.tsx';
import { Guarantees } from './pages/Guarantees.tsx';
import { TechnicalReport, WarrantyTerm } from './pages/Papers.tsx';
import { Prices } from './pages/Prices.tsx';
import { Balances } from './pages/Balances.tsx';
import { Bills } from './pages/Bills.tsx';
import { CommissionReceipt, Commissions } from './pages/Commissions.tsx';
import { Companies, InvoicePage, InvoicePrint } from './pages/Companies.tsx';
import { Count } from './pages/Count.tsx';
import { CustomerDetail, Customers } from './pages/Customers.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Duplicates } from './pages/Duplicates.tsx';
import { Estimates } from './pages/Estimates.tsx';
import { Cash, Reports } from './pages/Finance.tsx';
import { Forgotten } from './pages/Forgotten.tsx';
import { ImportSheet } from './pages/Import.tsx';
import { ImportInvoice } from './pages/Invoice.tsx';
import { Origins, Times, Warranties } from './pages/Insights.tsx';
import { Label } from './pages/Label.tsx';
import { LoanTerm } from './pages/LoanTerm.tsx';
import { NewOrder } from './pages/NewOrder.tsx';
import { Order } from './pages/Order.tsx';
import { Orders } from './pages/Orders.tsx';
import { OutsidePage } from './pages/Outside.tsx';
import { PartLabels } from './pages/PartLabels.tsx';
import { Print } from './pages/Print.tsx';
import { Profit } from './pages/Profit.tsx';
import { Queue } from './pages/Queue.tsx';
import { PaymentReceipt, SaleReceipt, UsedReceipt } from './pages/Receipt.tsx';
import { SaleHistory, SalePage } from './pages/Sale.tsx';
import { Sales } from './pages/Sales.tsx';
import { Services } from './pages/Services.tsx';
import { Settings } from './pages/Settings.tsx';
import { Shopping } from './pages/Shopping.tsx';
import { Sign } from './pages/Sign.tsx';
import { Stock } from './pages/Stock.tsx';
import { Team } from './pages/Team.tsx';
import { Track } from './pages/Track.tsx';
import { UsedList, UsedPage } from './pages/Used.tsx';
import { program } from './program.ts';
import { GlobalSearch } from './Search.tsx';
import { applyTheme } from './theme.ts';
import { Loading, Toaster } from './ui.tsx';

interface AppSession { user: User; shop: Shop; needsRecovery: boolean; can: (permission: Permission) => boolean; reload: () => Promise<void> }
const SessionContext = createContext<AppSession | null>(null);
export const useSession = () => useContext(SessionContext)!;

export function App() {
  return (
    <><Toaster /><Routes>
      <Route path="/acompanhar/:token" element={<Track />} />
      <Route element={<Staff />}>
        <Route path="/ordens/:id/imprimir" element={<Print />} />
        <Route path="/ordens/:id/garantia" element={<WarrantyTerm />} />
        <Route path="/ordens/:id/laudo" element={<TechnicalReport />} />
        <Route path="/ordens/:id/etiqueta" element={<Label />} />
        <Route path="/ordens/:id/recibo/:pagamento" element={<PaymentReceipt />} />
        <Route path="/vendas/:id/recibo" element={<SaleReceipt />} />
        <Route path="/usados/:id/recibo" element={<UsedReceipt />} />
        <Route path="/comissoes/:id/demonstrativo" element={<CommissionReceipt />} />
        <Route path="/faturas/:id/imprimir" element={<InvoicePrint />} />
        <Route path="/emprestimos/:id/termo" element={<LoanTerm />} />
        <Route path="/estoque/etiquetas" element={<PartLabels />} />
        <Route path="/ordens/:id/assinar/:etapa" element={<Sign />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="/ordens" element={<Orders />} />
          <Route path="/ordens/quadro" element={<Board />} />
          <Route path="/garantias" element={<Guarantees />} />
          <Route path="/estoque/precos" element={<Prices />} />
          <Route path="/relatorios/origem" element={<Origins />} />
          <Route path="/orcamentos" element={<Estimates />} />
          <Route path="/fora" element={<OutsidePage />} />
          <Route path="/empresas" element={<Companies />} />
          <Route path="/faturas/:id" element={<InvoicePage />} />
          <Route path="/relatorios/tempo" element={<Times />} />
          <Route path="/relatorios/garantia" element={<Warranties />} />
          <Route path="/avisos" element={<Queue />} />
          <Route path="/agenda" element={<Agenda />} />
          <Route path="/comissoes" element={<Commissions />} />
          <Route path="/clientes/importar" element={<ImportSheet key="customers" kind="customers" />} />
          <Route path="/estoque/importar" element={<ImportSheet key="parts" kind="parts" />} />
          <Route path="/vendas" element={<Sales />} />
          <Route path="/vendas/historico" element={<SaleHistory />} />
          <Route path="/vendas/:id" element={<SalePage />} />
          <Route path="/usados" element={<UsedList />} />
          <Route path="/usados/:id" element={<UsedPage />} />
          <Route path="/compras" element={<Shopping />} />
          <Route path="/receber" element={<Balances />} />
          <Route path="/servicos" element={<Services />} />
          <Route path="/ordens/nova" element={<NewOrder />} />
          <Route path="/ordens/:id" element={<Order />} />
          <Route path="/clientes" element={<Customers />} />
          <Route path="/esquecidos" element={<Forgotten />} />
          <Route path="/contas" element={<Bills />} />
          <Route path="/estoque/nota" element={<ImportInvoice />} />
          <Route path="/estoque/contagem" element={<Count />} />
          <Route path="/clientes/repetidos" element={<Duplicates />} />
          <Route path="/clientes/:id" element={<CustomerDetail />} />
          <Route path="/estoque" element={<Stock />} />
          <Route path="/caixa" element={<Cash />} />
          <Route path="/relatorios" element={<Reports />} />
          <Route path="/relatorios/lucro" element={<Profit />} />
          <Route path="/funcionarios" element={<Team />} />
          <Route path="/ajustes/:secao?" element={<Settings />} />
          <Route path="*" element={<div className="empty"><p>Página não encontrada.</p><Link className="btn" to="/ordens">Ver ordens</Link></div>} />
        </Route>
      </Route>
    </Routes></>
  );
}

function Staff() {
  const { data, error, reload } = useGet<Session>('/session');
  useEffect(() => {
    const expired = () => void reload();
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [reload]);
  const color = data?.shop.themeColor;
  useEffect(() => { if (color) applyTheme(color); }, [color]);
  if (!data) return <Loading error={error} retry={reload} />;
  if (!data.user) return <><Auth setup={data.needsSetup} shopName={data.shop.name} onDone={reload} /><div className="window-corner"><WindowControls /></div></>;
  const { user } = data;
  return <SessionContext value={{ user, shop: data.shop, needsRecovery: data.needsRecovery, can: (permission) => can(user, permission), reload }}><Outlet /></SessionContext>;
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

type NavItem = [path: string, label: string, icon: LucideIcon, only?: 'admin' | Permission];
const NAV: [group: string, items: NavItem[]][] = [
  ['Atendimento', [['/', 'Painel', LayoutDashboard], ['/avisos', 'Avisos', BellRing], ['/agenda', 'Agenda', CalendarDays], ['/ordens', 'Ordens', ClipboardList], ['/orcamentos', 'Orçamento rápido', MessageCircleQuestion], ['/fora', 'Fora da loja', Replace], ['/vendas', 'Vendas', ShoppingBag], ['/clientes', 'Clientes', Users]]],
  ['Estoque', [['/estoque', 'Peças', Boxes], ['/compras', 'Lista de compras', ShoppingCart], ['/usados', 'Usados', Smartphone], ['/servicos', 'Serviços', Wrench]]],
  ['Financeiro', [['/receber', 'A receber', Banknote], ['/empresas', 'Empresas', Building2], ['/contas', 'Contas a pagar', CalendarClock, 'admin'], ['/caixa', 'Caixa', Wallet, 'cash'], ['/relatorios', 'Relatórios', ChartNoAxesColumn, 'admin']]],
  ['Loja', [['/funcionarios', 'Funcionários', IdCard, 'admin'], ['/ajustes', 'Ajustes', Gear]]],
];
const NavGroups = ({ user }: { user: User }) => NAV.map(([group, items]) => [group, items.filter(([, , , only]) => !only || (only === 'admin' ? user.role === 'admin' : can(user, only)))] as const).map(([group, items]) => (
  <div key={group} className="nav-group"><p aria-hidden>{group}</p><ul aria-label={group}>{items.map(([to, label, Icon]) => (
    <li key={to}><NavLink to={to} end={to === '/'}><Icon aria-hidden />{label}</NavLink></li>))}</ul></div>
));

function Layout() {
  const { shop, user, reload } = useSession();
  const { busy, run } = useAction();
  const menu = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  useEffect(() => { menu.current?.close(); window.scrollTo(0, 0); }, [pathname]);
  const account = (
    <div className="account">
      <div><strong>{user.name}</strong><small>{ROLE_LABEL[user.role]}</small></div>
      <button className="icon-btn" aria-label="Sair" title="Sair" disabled={busy}
        onClick={() => run(async () => { await api('POST', '/logout'); await reload(); })}><LogOut aria-hidden /></button>
    </div>
  );
  return (
    <div className="shell">
      <a className="skip" href="#conteudo">Ir para o conteúdo</a>
      <header className="sidebar">
        <Link to="/" className="brand">{shop.name}</Link>
        <GlobalSearch />
        <Link to="/ordens/nova" className="btn new-order"><Plus aria-hidden />Nova ordem</Link>
        <nav aria-label="Principal"><NavGroups user={user} /></nav>
        {account}
        <WindowControls />
      </header>
      <main id="conteudo" tabIndex={-1}><Outlet /></main>
      <nav className="bottom-nav" aria-label="Atalhos">
        <NavLink to="/" end><LayoutDashboard aria-hidden />Painel</NavLink>
        <NavLink to="/ordens" end><ClipboardList aria-hidden />Ordens</NavLink>
        <NavLink to="/ordens/nova"><CirclePlus aria-hidden />Nova</NavLink>
        <NavLink to="/vendas"><ShoppingBag aria-hidden />Vendas</NavLink>
        <button onClick={() => menu.current?.showModal()}><Menu aria-hidden />Mais</button>
      </nav>
      <dialog ref={menu} className="menu" aria-label="Menu" onClick={(e) => { if (e.target === e.currentTarget || (e.target as Element).closest('a')) e.currentTarget.close(); }}>
        <div className="menu-body"><div className="split"><strong>{shop.name}</strong><button className="icon-btn" aria-label="Fechar menu" onClick={() => menu.current?.close()}><X aria-hidden /></button></div>
          <nav aria-label="Todas as páginas"><NavGroups user={user} /></nav>{account}</div>
      </dialog>
    </div>
  );
}

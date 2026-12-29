import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity, BarChart3, Bot, Building2, CandlestickChart, FlaskConical, LayoutDashboard,
  LogOut, ScrollText, ShieldCheck, Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useAccount } from '../account/AccountContext';

const NAV_GROUPS: Array<{ label: string; items: Array<{ to: string; label: string; icon: typeof Activity; end?: boolean }> }> = [
  { label: 'Floor', items: [
    { to: '/', label: 'AI Trading Floor', icon: Building2, end: true },
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/market', label: 'Market', icon: CandlestickChart },
  ] },
  { label: 'Trading', items: [
    { to: '/orders', label: 'Orders', icon: ScrollText },
    { to: '/agents', label: 'Agents', icon: Bot },
  ] },
  { label: 'Intelligence', items: [
    { to: '/research', label: 'Research', icon: FlaskConical },
    { to: '/backtests', label: 'Backtests', icon: BarChart3 },
  ] },
  { label: 'Account', items: [
    { to: '/team', label: 'Team', icon: Users },
    { to: '/risk', label: 'Risk & Safety', icon: ShieldCheck },
  ] },
];

const TITLES: Record<string, string> = {
  '/': 'AI Trading Floor', '/dashboard': 'Dashboard', '/market': 'Market', '/orders': 'Orders',
  '/agents': 'Agents', '/research': 'Research', '/backtests': 'Backtests', '/team': 'Team', '/risk': 'Risk & Safety',
};

export function AppShell() {
  const { role, accountId, signOut } = useAuth();
  const { data, online, reconciliationReady } = useAccountWithSummary();
  const location = useLocation();
  const pnl = data.portfolio ? data.portfolio.equity - data.portfolio.startingCash : null;
  const pageTitle = TITLES[location.pathname] ?? 'Virtual Trading Office';

  return <div className="shell">
    <aside className="sidebar">
      <NavLink to="/" className="brand" aria-label="Virtual Trading Office home">
        <span className="brand-mark"><Activity size={18} /></span>
        <span className="brand-text"><strong>Virtual Trading Office</strong><small>PAPER WORKSTATION</small></span>
      </NavLink>
      <nav className="nav" aria-label="Main navigation">
        {NAV_GROUPS.map(group => <div className="nav-group" key={group.label}>
          <span className="nav-label">{group.label}</span>
          {group.items.map(item => <NavLink key={item.to} to={item.to} end={item.end}
            className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            <item.icon size={16} /><span>{item.label}</span>
          </NavLink>)}
        </div>)}
      </nav>
      <div className="sidebar-foot">
        <div className="side-status">
          <span><i className={online ? 'dot online' : 'dot offline'} /> {online ? 'API connected' : 'Reconnecting'}</span>
          <span><i className={reconciliationReady ? 'dot online' : 'dot warn'} /> {reconciliationReady ? 'Ledger in sync' : 'Ledger check pending'}</span>
          <span><i className="dot paper" /> Paper mode · no real orders</span>
        </div>
        <div className="side-user">
          <span><strong>{role || 'USER'}</strong><small>{accountId || 'no account'}</small></span>
          <button type="button" onClick={() => void signOut()} title="Sign out"><LogOut size={15} /></button>
        </div>
      </div>
    </aside>
    <div className="shell-main">
      <header className="topbar">
        <div className="topbar-title"><span>Virtual Trading Office</span><strong>{pageTitle}</strong></div>
        <div className="topbar-meta">
          <span className={`live-pill ${online ? 'ok' : 'warn'}`}><i /> {online ? 'Live paper account' : 'API offline'}</span>
          {data.automation?.running && <span className="run-pill"><i /> Automation running</span>}
          {data.risk?.active && <span className="kill-pill">Kill switch active</span>}
          <div className="topbar-pnl">
            <span>Paper net P&amp;L</span>
            <strong className={pnl === null ? '' : pnl >= 0 ? 'positive' : 'negative'}>
              {pnl === null ? '—' : `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`}
            </strong>
          </div>
        </div>
      </header>
      <main className="shell-content"><Outlet /></main>
    </div>
  </div>;
}

/** Small derived summary so the shell does not duplicate reconciliation logic. */
function useAccountWithSummary() {
  const account = useAccount();
  const reconciliationReady = account.data.reconciliation?.reconciled === true;
  return { ...account, reconciliationReady };
}

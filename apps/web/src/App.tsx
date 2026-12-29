import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AccountProvider } from './account/AccountContext';
import { AppShell } from './components/AppShell';
import { useAuth } from './auth/AuthContext';
import LoginPage from './pages/LoginPage';
import TradingFloorPage from './pages/TradingFloorPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const MarketPage = lazy(() => import('./pages/MarketPage'));
const OrdersPage = lazy(() => import('./pages/OrdersPage'));
const AgentsPage = lazy(() => import('./pages/AgentsPage'));
const ResearchPage = lazy(() => import('./pages/ResearchPage'));
const BacktestsPage = lazy(() => import('./pages/BacktestsPage'));
const TeamPage = lazy(() => import('./pages/TeamPage'));
const RiskPage = lazy(() => import('./pages/RiskPage'));

function ProtectedLayout() {
  const { token } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  return <AccountProvider><AppShell /></AccountProvider>;
}

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route element={<ProtectedLayout />}>
      <Route index element={<TradingFloorPage />} />
      <Route path="dashboard" element={<Suspense fallback={<div className="route-loading">Loading dashboard…</div>}><DashboardPage /></Suspense>} />
      <Route path="market" element={<Suspense fallback={<div className="route-loading">Loading market…</div>}><MarketPage /></Suspense>} />
      <Route path="orders" element={<Suspense fallback={<div className="route-loading">Loading orders…</div>}><OrdersPage /></Suspense>} />
      <Route path="agents" element={<Suspense fallback={<div className="route-loading">Loading agents…</div>}><AgentsPage /></Suspense>} />
      <Route path="research" element={<Suspense fallback={<div className="route-loading">Loading research…</div>}><ResearchPage /></Suspense>} />
      <Route path="backtests" element={<Suspense fallback={<div className="route-loading">Loading backtests…</div>}><BacktestsPage /></Suspense>} />
      <Route path="team" element={<Suspense fallback={<div className="route-loading">Loading team…</div>}><TeamPage /></Suspense>} />
      <Route path="risk" element={<Suspense fallback={<div className="route-loading">Loading risk controls…</div>}><RiskPage /></Suspense>} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

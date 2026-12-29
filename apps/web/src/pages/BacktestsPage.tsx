import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import BacktestPanel from '../BacktestPanel';

export default function BacktestsPage() {
  const { online } = useAccount();
  const { role } = useAuth();
  return <>
    <PageHeader eyebrow="Intelligence" title="Backtests" subtitle="Run deterministic strategy simulations on pasted OHLC candles. Results include fees, slippage and drawdown assumptions; they are not proof of future returns." />
    <BacktestPanel online={online} role={role} />
  </>;
}

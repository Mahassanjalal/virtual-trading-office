import { Link } from 'react-router-dom';
import {
  Activity, ArrowUpRight, Bot, Building2, CircleDollarSign, Pause, Play, ScrollText, ShieldCheck, Wallet,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';

function money(value: number): string {
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function DashboardPage() {
  const { role } = useAuth();
  const { data, online, busy, toggleAutomation, toggleKillSwitch } = useAccount();
  const portfolio = data.portfolio;
  const market = data.market;
  const automation = data.automation;
  const killSwitch = data.risk?.active ?? false;
  const canControl = ['OWNER', 'ADMIN', 'OPERATOR'].includes(role);

  const pnl = portfolio ? portfolio.equity - portfolio.startingCash : 0;
  const returnPct = portfolio && portfolio.startingCash > 0 ? (pnl / portfolio.startingCash) * 100 : 0;
  const exposure = portfolio?.positions.reduce((sum, position) => sum + position.marketValueUsd, 0) ?? 0;
  const activeAgents = data.agents.filter(agent => agent.status === 'ACTIVE').length;
  const openOrders = data.orders.filter(order => order.status === 'PENDING' || order.status === 'PARTIALLY_FILLED').length;

  return <>
    <PageHeader eyebrow="Overview" title="Dashboard" subtitle="Account health, portfolio, market watch and controls for this paper account."
      actions={<Link className="btn primary" to="/"><Building2 size={15} /> Open AI Trading Floor <ArrowUpRight size={14} /></Link>} />

    <section className="metric-grid" aria-label="Account metrics">
      <article className="metric-card">
        <span><CircleDollarSign size={15} /> Paper equity</span>
        <strong>{portfolio ? money(portfolio.equity) : '—'}</strong>
        <small>{portfolio ? `Cash ${money(portfolio.cash)} · persisted ledger` : 'Waiting for account data'}</small>
      </article>
      <article className="metric-card">
        <span><Activity size={15} /> Net P&amp;L</span>
        <strong className={pnl >= 0 ? 'positive' : 'negative'}>{portfolio ? `${pnl >= 0 ? '+' : '-'}${money(Math.abs(pnl))}` : '—'}</strong>
        <small>{portfolio ? `${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}% since start · paper only` : 'Includes fees and mark-to-market'}</small>
      </article>
      <article className="metric-card">
        <span><Wallet size={15} /> Open exposure</span>
        <strong>{portfolio ? money(exposure) : '—'}</strong>
        <small>{portfolio ? `${portfolio.openPositions} position(s) · unrealized ${portfolio.unrealizedPnl >= 0 ? '+' : '-'}${money(Math.abs(portfolio.unrealizedPnl))}` : 'No positions yet'}</small>
      </article>
      <article className="metric-card">
        <span><Bot size={15} /> Agents</span>
        <strong>{activeAgents} <em>/ {data.agents.length} active</em></strong>
        <small>{data.agents.length - activeAgents} watching, paused or stopped</small>
      </article>
      <article className="metric-card">
        <span><ScrollText size={15} /> Orders today</span>
        <strong>{portfolio?.ordersToday ?? 0} <em>· {openOrders} open</em></strong>
        <small>Fees paid {portfolio ? money(portfolio.fees) : '—'}</small>
      </article>
      <article className="metric-card">
        <span><ShieldCheck size={15} /> Risk guard</span>
        <strong className={killSwitch ? 'negative' : 'positive'}>{killSwitch ? 'KILL SWITCH' : 'PAPER SAFE'}</strong>
        <small>{data.policy ? `Policy v${data.policy.version} · max order ${money(data.policy.maxOrderNotionalUsd)}` : 'Live execution disabled'}</small>
      </article>
    </section>

    <div className="dashboard-grid">
      <section className="card">
        <div className="card-head">
          <div><strong>Portfolio positions</strong><span>Marked with the latest feed prices</span></div>
          <small>{portfolio?.positions.length ?? 0} open</small>
        </div>
        {portfolio && portfolio.positions.length > 0
          ? <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Agent</th><th>Symbol</th><th>Quantity</th><th>Avg entry</th><th>Mark</th><th>Value</th><th>Unrealized</th></tr></thead>
            <tbody>{portfolio.positions.map(position => <tr key={`${position.agentId ?? 'manual'}-${position.symbol}`}>
              <td>{position.agentId ?? 'Manual'}</td>
              <td>{position.symbol}</td>
              <td>{position.quantity}</td>
              <td>{money(position.averageEntryPrice)}</td>
              <td>{money(position.markPrice)}</td>
              <td>{money(position.marketValueUsd)}</td>
              <td className={position.unrealizedPnlUsd >= 0 ? 'positive' : 'negative'}>{position.unrealizedPnlUsd >= 0 ? '+' : '-'}{money(Math.abs(position.unrealizedPnlUsd))}</td>
            </tr>)}</tbody>
          </table></div>
          : <p className="empty-state">No open paper positions. Activate an agent and start the paper bots, or submit a manual paper order.</p>}
      </section>

      <section className="card">
        <div className="card-head">
          <div><strong>Market watch</strong><span>{market?.source ?? 'CONNECTING'} · {market?.status ?? 'CONNECTING'} · public data only</span></div>
          <Link to="/market" className="btn ghost">Open chart <ArrowUpRight size={13} /></Link>
        </div>
        <div className="watch-list">{(market?.quotes ?? []).map(quote => <div key={quote.symbol} className="watch-row">
          <span><strong>{quote.symbol}</strong><small>{quote.tickCount} ticks · {new Date(quote.updatedAt).toLocaleTimeString()}</small></span>
          <span className="watch-values"><strong>{money(quote.price)}</strong><em className={quote.change24hPct >= 0 ? 'positive' : 'negative'}>{quote.change24hPct >= 0 ? '+' : ''}{quote.change24hPct.toFixed(2)}%</em></span>
        </div>)}
        {(market?.quotes.length ?? 0) === 0 && <p className="empty-state">Waiting for the market feed.</p>}</div>
      </section>

      <section className="card">
        <div className="card-head">
          <div><strong>Strategy automation &amp; safety</strong><span>Paper orders only. Live execution stays locked.</span></div>
        </div>
        <div className="control-rows">
          <div className="control-row">
            <span><strong>Strategy runner</strong><small>{automation?.running ? `Running · ${automation.cycles} cycles · ${automation.signals} signals · ${automation.ordersSubmitted} orders` : 'Stopped · awaiting operator start'}</small></span>
            <button type="button" className={automation?.running ? 'btn danger' : 'btn primary'} disabled={!online || busy !== null || !canControl} onClick={() => void toggleAutomation()}>
              {automation?.running ? <Pause size={14} /> : <Play size={14} />} {automation?.running ? 'Stop bots' : 'Start bots'}
            </button>
          </div>
          <div className="control-row">
            <span><strong>Account kill switch</strong><small>{killSwitch ? 'Active · new paper orders and open-order fills are blocked' : 'Inactive · paper risk checks stay enforced'}</small></span>
            <button type="button" className={killSwitch ? 'btn warn' : 'btn ghost'} disabled={!online || busy !== null || !canControl} onClick={() => void toggleKillSwitch()}>
              {killSwitch ? 'Resume paper' : 'Activate kill switch'}
            </button>
          </div>
          <div className="control-row">
            <span><strong>Ledger reconciliation</strong><small>{data.reconciliation ? (data.reconciliation.reconciled ? `OK · checked ${new Date(data.reconciliation.checkedAt).toLocaleTimeString()}` : `${data.reconciliation.issueCount} issue(s) · new orders are paused`) : 'Pending first check'}</small></span>
            <Link to="/risk" className="btn ghost">Risk &amp; safety</Link>
          </div>
          {automation?.lastError && <p className="inline-error">{automation.lastError}</p>}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div><strong>Recent activity</strong><span>Latest account events from the backend journal</span></div>
          <Link to="/" className="btn ghost">Floor events</Link>
        </div>
        {data.events.length === 0
          ? <p className="empty-state">No account events recorded yet.</p>
          : <div className="activity-list">{data.events.slice(0, 8).map(event => <div key={event.id}>
            <i className={`event-dot ${event.type.includes('REJECT') ? 'red' : event.type.includes('FILL') ? 'green' : 'blue'}`} />
            <section><strong>{event.agentId ? `${event.agentId} · ` : ''}{event.type}</strong><p>{event.message}</p><small>{new Date(event.timestamp).toLocaleTimeString()} · paper API</small></section>
          </div>)}</div>}
      </section>
    </div>
  </>;
}

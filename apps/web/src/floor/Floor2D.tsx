import type { ApiPortfolio } from '../api';
import type { FloorAgent, FloorExchange } from './chat';

export function Floor2D({ agents, selectedId, onSelect, bubbles, talkingIds, exchanges, portfolio }: {
  agents: FloorAgent[]; selectedId: string; onSelect: (id: string) => void;
  bubbles: Record<string, string>; talkingIds: Set<string>; exchanges: FloorExchange[];
  portfolio: ApiPortfolio | null;
}) {
  const pnlFor = (agentId: string) => portfolio?.positions
    .filter(position => position.agentId === agentId)
    .reduce((sum, position) => sum + position.unrealizedPnlUsd, 0) ?? 0;
  if (agents.length === 0) return <div className="floor2d-empty">No agents in this account yet. Create one on the Agents page.</div>;
  return <div className="floor2d" role="list" aria-label="2D trading floor">
    {agents.map(agent => {
      const bubble = bubbles[agent.id];
      const exchange = exchanges.find(item => item.aId === agent.id || item.bId === agent.id);
      const partnerId = exchange ? (exchange.aId === agent.id ? exchange.bId : exchange.aId) : undefined;
      const partner = partnerId ? agents.find(item => item.id === partnerId) : undefined;
      const pnl = pnlFor(agent.id);
      return <button key={agent.id} type="button" role="listitem"
        className={`floor2d-card${selectedId === agent.id ? ' selected' : ''}${talkingIds.has(agent.id) ? ' talking' : ''}`}
        onClick={() => onSelect(agent.id)}>
        <div className="floor2d-head">
          <span className="floor2d-avatar" style={{ background: agent.color }}>{agent.name.slice(0, 2).toUpperCase()}</span>
          <span className="floor2d-who"><strong>{agent.name}</strong><small>{agent.strategy} · {agent.symbol}</small></span>
          <em className={`status-pill ${agent.status.toLowerCase()}`}>{agent.status}</em>
        </div>
        <div className="floor2d-stats">
          <span>Unrealized P&amp;L <strong className={pnl >= 0 ? 'positive' : 'negative'}>{pnl >= 0 ? '+' : '-'}${Math.abs(pnl).toFixed(2)}</strong></span>
          <span>Risk budget <strong>${agent.riskBudgetUsd}</strong></span>
        </div>
        {bubble && <p className="floor2d-bubble" style={{ borderColor: agent.color }}>{bubble}</p>}
        {talkingIds.has(agent.id) && partner && <small className="floor2d-partner">In conversation with {partner.name}</small>}
      </button>;
    })}
  </div>;
}

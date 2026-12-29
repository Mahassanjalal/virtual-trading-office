import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { AgentConfigPanel } from '../AgentConfigPanel';
import { AgentCreationPanel } from '../AgentCreationPanel';
import { vtoApi, type ApiAgent, type ApiAgentDecision } from '../api';

function DecisionTrace({ agentId, online, refreshKey }: { agentId: string; online: boolean; refreshKey: number }) {
  const [decisions, setDecisions] = useState<ApiAgentDecision[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!online || !agentId) return;
    setLoading(true); setError(null);
    try { setDecisions(await vtoApi.agentDecisions(agentId, 20)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to load decision traces.'); }
    finally { setLoading(false); }
  }, [online, agentId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load, refreshKey]);

  return <section className="card decision-card" style={{ marginTop: 12 }}>
    <div className="card-head">
      <div><strong>Decision trace</strong><span>Why this agent acted or skipped: signal, risk outcome, order link and config version</span></div>
      <button type="button" className="btn ghost" onClick={() => void load()} disabled={!online || loading}>
        <RefreshCw size={13} /> {loading ? 'Loading…' : 'Refresh'}
      </button>
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {decisions.length === 0
      ? <p className="empty-state">{online ? 'No decisions recorded yet. Traces appear when the strategy runner evaluates this agent (HOLD signals are not traced).' : 'Decision traces need the account API.'}</p>
      : <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Time</th><th>Action</th><th>Reason</th><th>Risk</th><th>Order</th><th>Config</th></tr></thead>
        <tbody>{decisions.map(item => <tr key={item.decisionId}>
          <td>{new Date(item.decidedAt).toLocaleTimeString()}</td>
          <td><em className={`tag ${item.action === 'SKIPPED' ? '' : item.action === 'BUY' ? 'ok' : 'warn'}`}>{item.action}</em></td>
          <td>{item.reason}{Object.keys(item.detail).length > 0 ? <small className="trace-detail"> {JSON.stringify(item.detail)}</small> : null}</td>
          <td>{item.riskApproved === null ? '—' : item.riskApproved ? 'APPROVED' : `REJECTED${item.riskReasons.length ? ` (${item.riskReasons.join(', ')})` : ''}`}</td>
          <td>{item.orderId ? <code title={item.orderId}>{item.orderId.slice(0, 8)}</code> : '—'}{item.orderStatus ? ` · ${item.orderStatus}` : ''}</td>
          <td>v{item.configVersion}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

export default function AgentsPage() {
  const { role } = useAuth();
  const { data, online, busy, refresh, setAgentStatus, actionError } = useAccount();
  const [selectedId, setSelectedId] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const canControl = ['OWNER', 'ADMIN', 'OPERATOR'].includes(role);
  const selected = data.agents.find(agent => agent.id === selectedId) ?? data.agents[0];

  useEffect(() => {
    if (data.agents.length > 0 && !data.agents.some(agent => agent.id === selectedId)) setSelectedId(data.agents[0].id);
  }, [data.agents, selectedId]);

  return <>
    <PageHeader eyebrow="Trading team" title="Agents" subtitle="Create, configure and pause account-scoped paper agents. New agents start paused and never submit orders until activated and the runner is started." />
    {actionError && <p className="inline-error" role="alert">{actionError}</p>}
    <div className="agents-layout">
      <section className="card">
        <div className="card-head"><div><strong>Agent roster</strong><span>{data.agents.length} configured · {data.agents.filter(agent => agent.status === 'ACTIVE').length} active</span></div></div>
        <div className="agent-list">
          {data.agents.map((agent, index) => <button key={agent.id} type="button"
            className={`agent-list-row${selected?.id === agent.id ? ' selected' : ''}`}
            onClick={() => setSelectedId(agent.id)}>
            <span className="agent-list-avatar" data-index={index % 8}>{agent.name.slice(0, 2).toUpperCase()}</span>
            <span className="agent-list-main"><strong>{agent.name}</strong><small>{agent.strategy} · {agent.symbol} · budget ${agent.riskBudgetUsd}</small></span>
            <em className={`status-pill ${agent.status.toLowerCase()}`}>{agent.status}</em>
          </button>)}
          {data.agents.length === 0 && <p className="empty-state">No agents in this account yet. Create the first one below.</p>}
        </div>
        {selected && <div className="agent-detail">
          <div className="card-head"><div><strong>{selected.name}</strong><span>{selected.id} · config v{selected.strategyConfigVersion}</span></div>
            {canControl && <button type="button" className="btn ghost" disabled={!online || busy !== null}
              onClick={() => void setAgentStatus(selected.id, selected.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')}>
              {selected.status === 'ACTIVE' ? <Pause size={14} /> : <Play size={14} />} {selected.status === 'ACTIVE' ? 'Pause agent' : 'Activate agent'}
            </button>}
          </div>
          <AgentConfigPanel agent={selected as ApiAgent} online={online} role={role} onSaved={async () => { await refresh(); setRefreshKey(key => key + 1); }} />
          <DecisionTrace agentId={selected.id} online={online} refreshKey={refreshKey} />
        </div>}
      </section>
      <div className="agents-side">
        <AgentCreationPanel online={online} role={role} onCreated={async agent => {
          await refresh();
          setSelectedId(agent.id);
        }} />
        <section className="card safety-card">
          <strong>How paper agents work</strong>
          <ul>
            <li>Each agent runs a deterministic built-in strategy on public market history. The Regime trend strategy trades only when the EMA gap is clear and ATR volatility stays under its ceiling.</li>
            <li>Orders pass the account risk policy inside the locked database transaction.</li>
            <li>Pause or stop an agent before editing its strategy parameters.</li>
            <li>Only an operator, admin or owner can start the strategy runner.</li>
            <li>Every buy, sell and skipped signal is traced; simulated results never prove future profit.</li>
          </ul>
        </section>
      </div>
    </div>
  </>;
}

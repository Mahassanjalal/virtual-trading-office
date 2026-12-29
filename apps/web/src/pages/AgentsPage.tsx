import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { AgentConfigPanel } from '../AgentConfigPanel';
import { AgentCreationPanel } from '../AgentCreationPanel';
import type { ApiAgent } from '../api';

export default function AgentsPage() {
  const { role } = useAuth();
  const { data, online, busy, refresh, setAgentStatus, actionError } = useAccount();
  const [selectedId, setSelectedId] = useState('');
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
          <AgentConfigPanel agent={selected as ApiAgent} online={online} role={role} onSaved={async () => { await refresh(); }} />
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
            <li>Each agent runs a deterministic built-in strategy on public market history.</li>
            <li>Orders pass the account risk policy inside the locked database transaction.</li>
            <li>Pause or stop an agent before editing its strategy parameters.</li>
            <li>Only an operator, admin or owner can start the strategy runner.</li>
          </ul>
        </section>
      </div>
    </div>
  </>;
}

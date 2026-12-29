import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Box, Building2, Camera, Focus, LayoutGrid, MessageCircle, Pause, Play, ShieldAlert, Video,
} from 'lucide-react';
import { AgentConfigPanel } from '../AgentConfigPanel';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { useFloorChatter, strategyProfile, type FloorAgent } from '../floor/chat';
import { Floor2D } from '../floor/Floor2D';
import type { CameraMode } from '../floor/FloorScene';
import { agentColor, type Vec3 } from '../floor/layout';

const FloorCanvas = lazy(() => import('../floor/FloorScene').then(module => ({ default: module.FloorCanvas })));

type PanelTab = 'agent' | 'chat' | 'events';
type FloorView = '3d' | '2d';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const PROFILE_LABEL: Record<ReturnType<typeof strategyProfile>, string> = {
  trend: 'Trend follower', momentum: 'Momentum trader', mean: 'Mean-reversion desk',
  breakout: 'Breakout hunter', volatility: 'Volatility filter', scalp: 'Short-term scalper',
};

export default function TradingFloorPage() {
  const { role } = useAuth();
  const { data, online, actionError, busy, toggleKillSwitch, toggleAutomation, setAgentStatus, refresh } = useAccount();
  const [selectedId, setSelectedId] = useState('');
  const [view, setView] = useState<FloorView>(() => (prefersReducedMotion() ? '2d' : '3d'));
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [tab, setTab] = useState<PanelTab>('agent');
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const positionsRef = useRef<Map<string, Vec3>>(new Map());
  const canControl = ['OWNER', 'ADMIN', 'OPERATOR'].includes(role);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const floorAgents = useMemo<FloorAgent[]>(() => data.agents.map((agent, index) => ({
    id: agent.id, name: agent.name, symbol: agent.symbol, strategy: agent.strategy,
    status: agent.status, strategyParameters: agent.strategyParameters, riskBudgetUsd: agent.riskBudgetUsd,
    color: agentColor(index),
  })), [data.agents]);

  useEffect(() => {
    if (floorAgents.length === 0) { setSelectedId(''); return; }
    if (!floorAgents.some(agent => agent.id === selectedId)) setSelectedId(floorAgents[0].id);
  }, [floorAgents, selectedId]);

  const selected = floorAgents.find(agent => agent.id === selectedId) ?? floorAgents[0];
  const automationRunning = data.automation?.running ?? false;
  const killSwitch = data.risk?.active ?? false;
  const chatter = useFloorChatter({
    agents: floorAgents, events: data.events, market: data.market, portfolio: data.portfolio,
    automationRunning, killSwitch, policy: data.policy,
  });
  const handleSelect = useCallback((id: string) => setSelectedId(id), []);

  const selectedAgent = data.agents.find(agent => agent.id === selected?.id);
  const selectedPnl = data.portfolio?.positions.filter(position => position.agentId === selected?.id)
    .reduce((sum, position) => sum + position.unrealizedPnlUsd, 0) ?? 0;
  const selectedPositions = data.portfolio?.positions.filter(position => position.agentId === selected?.id) ?? [];
  const selectedOpenOrders = data.orders.filter(order => order.proposal.agentId === selected?.id
    && (order.status === 'PENDING' || order.status === 'PARTIALLY_FILLED'));
  const selectedEvents = data.events.filter(event => event.agentId === selected?.id);
  const activeAgents = floorAgents.filter(agent => agent.status === 'ACTIVE').length;
  const seatedAgents = new Set(chatter.exchanges.flatMap(exchange => [exchange.aId, exchange.bId]));
  const walkingAgents = chatter.exchanges.length;
  const latestEvent = data.events[0];
  const disabledControls = !online || busy !== null;

  return <div className="floor-page">
    <section className="floor-stage" aria-label="AI trading floor">
      {view === '3d'
        ? <Suspense fallback={<div className="floor-loading"><span className="brand-mark"><Building2 size={18} /></span>Preparing the 3D office…</div>}>
          <FloorCanvas agents={floorAgents} selectedId={selected?.id ?? ''} onSelect={handleSelect}
            exchanges={chatter.exchanges} bubbles={chatter.bubbles} talkingIds={chatter.talkingIds}
            automationRunning={automationRunning} killSwitch={killSwitch} portfolio={data.portfolio}
            market={data.market} cameraMode={cameraMode} reducedMotion={reducedMotion} positionsRef={positionsRef} />
        </Suspense>
        : <Floor2D agents={floorAgents} selectedId={selected?.id ?? ''} onSelect={handleSelect}
          bubbles={chatter.bubbles} talkingIds={chatter.talkingIds} exchanges={chatter.exchanges}
          portfolio={data.portfolio} />}

      <div className="floor-overlay floor-overlay-top">
        <div className="floor-title">
          <span className="floor-eyebrow"><Building2 size={13} /> LIVE PAPER FLOOR</span>
          <h1>AI Trading Floor</h1>
          <p>Agents research, trade, walk over and talk with each other. Every order stays simulated.</p>
        </div>
        <div className="floor-chips">
          <span className="floor-chip"><i className="dot online" /> {online ? 'Live account' : 'Reconnecting'}</span>
          <span className="floor-chip">{activeAgents} active / {floorAgents.length} agents</span>
          <span className={`floor-chip${automationRunning ? ' accent' : ''}`}><Activity size={12} /> {automationRunning ? 'Bots running' : 'Bots stopped'}</span>
          {data.market && (data.market.status !== 'RUNNING' || data.market.lastError) && <span className="floor-chip warn" title={data.market.lastError ?? 'Market feed is not running'}>
            <ShieldAlert size={12} /> Feed {data.market.status}{data.market.lastError ? ' · degraded' : ''}
          </span>}
          <span className="floor-chip"><MessageCircle size={12} /> {chatter.exchanges.length} live talk · {chatter.messages.length} messages</span>
          {walkingAgents > 0 && <span className="floor-chip accent"><Focus size={12} /> {walkingAgents} conversation{walkingAgents > 1 ? 's' : ''} on the floor · {seatedAgents.size} agents involved</span>}
        </div>
        <div className="floor-toolbar">
          <div className="segmented" role="group" aria-label="Floor view">
            <button type="button" className={view === '3d' ? 'active' : ''} onClick={() => setView('3d')}><Box size={13} /> 3D office</button>
            <button type="button" className={view === '2d' ? 'active' : ''} onClick={() => setView('2d')}><LayoutGrid size={13} /> 2D view</button>
          </div>
          {view === '3d' && <div className="segmented" role="group" aria-label="Camera">
            <button type="button" className={cameraMode === 'overview' ? 'active' : ''} onClick={() => setCameraMode('overview')}><Video size={13} /> Overview</button>
            <button type="button" className={cameraMode === 'follow' ? 'active' : ''} onClick={() => setCameraMode('follow')}><Camera size={13} /> Follow</button>
            <button type="button" className={cameraMode === 'top' ? 'active' : ''} onClick={() => setCameraMode('top')}><LayoutGrid size={13} /> Top</button>
          </div>}
          <div className="floor-actions">
            <button type="button" className={automationRunning ? 'btn danger' : 'btn primary'} disabled={disabledControls || !canControl}
              title={canControl ? undefined : 'Operator role required'} onClick={() => void toggleAutomation()}>
              {automationRunning ? <Pause size={14} /> : <Play size={14} />} {automationRunning ? 'Stop bots' : 'Start bots'}
            </button>
            <button type="button" className={killSwitch ? 'btn warn' : 'btn ghost'} disabled={disabledControls || !canControl}
              onClick={() => void toggleKillSwitch()}>
              <ShieldAlert size={14} /> {killSwitch ? 'Resume paper' : 'Kill switch'}
            </button>
          </div>
        </div>
      </div>

      {actionError && <div className="floor-error" role="alert">{actionError}</div>}

      <div className="floor-overlay floor-overlay-bottom">
        <div className="floor-ticker">
          <span className="ticker-label"><Activity size={12} /> {latestEvent ? latestEvent.type : 'FLOOR'}</span>
          <p>{latestEvent ? latestEvent.message : 'No account events yet. Start the paper bots or submit a paper order.'}</p>
          {latestEvent && <small>{new Date(latestEvent.timestamp).toLocaleTimeString()}</small>}
        </div>
        <div className="floor-legend">
          <span><i className="legend-dot active" /> Active</span>
          <span><i className="legend-dot watching" /> Watching</span>
          <span><i className="legend-dot paused" /> Paused / stopped</span>
          {view === '3d' && <span className="legend-hint">Click an agent · drag to orbit · scroll to zoom</span>}
        </div>
      </div>
    </section>

    <aside className="floor-side">
      <div className="floor-tabs" role="tablist" aria-label="Floor details">
        <button type="button" role="tab" aria-selected={tab === 'agent'} className={tab === 'agent' ? 'active' : ''} onClick={() => setTab('agent')}>Agent</button>
        <button type="button" role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
          Floor talk <em>{chatter.messages.length}</em>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'events'} className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>
          Events <em>{data.events.length}</em>
        </button>
      </div>

      {tab === 'agent' && (selected ? <div className="floor-panel">
        <div className="profile-card">
          <div className="avatar" style={{ background: selected.color }}>{selected.name.slice(0, 2).toUpperCase()}</div>
          <div><strong>{selected.name}</strong><span>{PROFILE_LABEL[strategyProfile(selected.strategy)]} · {selected.strategy}</span><small>{selected.symbol}{data.automation?.running ? ' · runner on' : ' · runner off'}</small></div>
          <em className={`status-pill ${selected.status.toLowerCase()}`}>{selected.status}</em>
        </div>
        <div className="floor-mini-stats">
          <div><span>Unrealized P&amp;L</span><strong className={selectedPnl >= 0 ? 'positive' : 'negative'}>{selectedPnl >= 0 ? '+' : '-'}${Math.abs(selectedPnl).toFixed(2)}</strong></div>
          <div><span>Open positions</span><strong>{selectedPositions.length}</strong></div>
          <div><span>Open paper orders</span><strong>{selectedOpenOrders.length}</strong></div>
          <div><span>Risk budget</span><strong>${selected.riskBudgetUsd.toFixed(0)}</strong></div>
          <div><span>Config version</span><strong>v{selectedAgent?.strategyConfigVersion ?? 1}</strong></div>
          <div><span>Desk</span><strong>#{floorAgents.findIndex(agent => agent.id === selected.id) + 1}</strong></div>
        </div>
        {selectedPositions.length > 0 && <div className="floor-position-list">
          {selectedPositions.map(position => <div key={position.symbol}>
            <span>{position.symbol}</span>
            <span>{position.quantity} @ ${position.averageEntryPrice.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
            <strong className={position.unrealizedPnlUsd >= 0 ? 'positive' : 'negative'}>{position.unrealizedPnlUsd >= 0 ? '+' : '-'}${Math.abs(position.unrealizedPnlUsd).toFixed(2)}</strong>
          </div>)}
        </div>}
        <div className="agent-actions">
          <button type="button" disabled={disabledControls || !canControl} onClick={() => void setAgentStatus(selected.id, selected.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')}>
            {selected.status === 'ACTIVE' ? <Pause size={14} /> : <Play size={14} />} {selected.status === 'ACTIVE' ? 'Pause selected agent' : 'Activate selected agent'}
          </button>
          <small>Agents in ACTIVE state can generate paper orders when the runner is on. Paused agents stay on the floor but do not trade.</small>
        </div>
        {selectedAgent && <AgentConfigPanel agent={selectedAgent} online={online} role={role} onSaved={async () => { await refresh(); }} />}
        <div className="panel-title activity-title"><div><strong>Agent activity</strong><span>Latest events for this agent</span></div></div>
        {selectedEvents.length === 0
          ? <div className="empty-events">No events recorded for {selected.name} yet.</div>
          : <div className="activity-list">{selectedEvents.slice(0, 8).map(event => <div key={event.id}>
            <i className={`event-dot ${event.type.includes('REJECT') ? 'red' : event.type.includes('FILL') ? 'green' : 'blue'}`} />
            <section><strong>{event.type}</strong><p>{event.message}</p><small>{new Date(event.timestamp).toLocaleTimeString()} · paper engine</small></section>
          </div>)}</div>}
      </div> : <div className="floor-panel empty-events">Select an agent on the floor to see its profile.</div>)}

      {tab === 'chat' && <div className="floor-panel">
        <div className="panel-title"><div><strong>Floor talk</strong><span>Live agent dialogue from market data, strategy settings and account events</span></div></div>
        <p className="floor-note">Simulated agent conversation. It reflects paper state only and never creates orders.</p>
        {chatter.messages.length === 0
          ? <div className="empty-events">The floor is quiet. Conversations start as soon as two agents are active or watching.</div>
          : <div className="chat-thread">{chatter.messages.map(message => {
            const speaker = floorAgents.find(agent => agent.id === message.speakerId);
            return <div key={message.id} className={`chat-line${message.kind === 'EVENT' ? ' event' : ''}`}>
              <span className="chat-avatar" style={{ background: speaker?.color ?? '#3a526e' }}>{message.speakerName.slice(0, 2).toUpperCase()}</span>
              <div>
                <strong>{message.speakerName}{message.listenerName ? <em> → {message.listenerName}</em> : null}</strong>
                <p>{message.text}</p>
                <small>{new Date(message.at).toLocaleTimeString()} · {message.kind === 'EVENT' ? 'event reaction' : 'floor talk'}</small>
              </div>
            </div>;
          })}</div>}
      </div>}

      {tab === 'events' && <div className="floor-panel">
        <div className="panel-title"><div><strong>Office activity</strong><span>Backend event journal for this paper account</span></div></div>
        {data.events.length === 0
          ? <div className="empty-events">No account events recorded yet.</div>
          : <div className="activity-list">{data.events.slice(0, 40).map(event => <div key={event.id}>
            <i className={`event-dot ${event.type.includes('REJECT') ? 'red' : event.type.includes('FILL') ? 'green' : 'blue'}`} />
            <section><strong>{event.agentId ? `${event.agentId} · ` : ''}{event.type}</strong><p>{event.message}</p><small>{new Date(event.timestamp).toLocaleTimeString()} · paper API</small></section>
          </div>)}</div>}
      </div>}
    </aside>
  </div>;
}

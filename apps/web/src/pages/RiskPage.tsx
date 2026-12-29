import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Building2, Pause, Play, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { RiskPolicyPanel } from '../components/RiskPolicyPanel';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { vtoApi, type ApiAuditEntry, type ApiAuditSearch } from '../api';

const AUDIT_ACTIONS = [
  '', 'RISK_POLICY_UPDATED', 'RISK_BREAKER_TRIPPED', 'RISK_BREAKER_RESET', 'KILL_SWITCH_ACTIVATED',
  'KILL_SWITCH_RESUMED', 'AUTOMATION_STARTED', 'AUTOMATION_STOPPED', 'ORDER_REJECTED', 'RESEARCH_PROPOSAL_DEPLOYED_PAPER',
];

function AuditJournal({ online }: { online: boolean }) {
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<ApiAuditSearch | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limit = 25;

  const load = useCallback(async () => {
    if (!online) return;
    setLoading(true); setError(null);
    try {
      setResult(await vtoApi.auditSearch({ action: action || undefined, search: appliedSearch || undefined, limit, offset }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Audit search failed.');
    } finally { setLoading(false); }
  }, [online, action, appliedSearch, offset]);

  useEffect(() => { void load(); }, [load]);

  const entries: ApiAuditEntry[] = result?.entries ?? [];
  const total = result?.total ?? 0;
  return <section className="card" style={{ marginTop: 16 }}>
    <div className="card-head"><div><strong>Audit journal</strong><span>Read-only search over account actions (owner and admin only)</span></div>
      <em className="tag">{total} record{total === 1 ? '' : 's'}</em></div>
    <form className="audit-filters" onSubmit={event => { event.preventDefault(); setOffset(0); setAppliedSearch(search.trim()); }}>
      <label>Action
        <select value={action} onChange={event => { setAction(event.target.value); setOffset(0); }} disabled={!online}>
          {AUDIT_ACTIONS.map(value => <option key={value} value={value}>{value || 'All actions'}</option>)}
        </select>
      </label>
      <label>Search details<input value={search} onChange={event => setSearch(event.target.value)} placeholder="resource id, breaker, reason…" maxLength={120} disabled={!online} /></label>
      <button type="submit" className="btn ghost" disabled={!online || loading}>Search</button>
    </form>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {loading && entries.length === 0
      ? <p className="empty-state">Loading audit records…</p>
      : entries.length === 0
        ? <p className="empty-state">{online ? 'No audit records match these filters.' : 'Audit search is unavailable while the API is offline.'}</p>
        : <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Time</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead>
          <tbody>{entries.map(entry => <tr key={entry.auditId}>
            <td>{new Date(entry.createdAt).toLocaleString()}</td>
            <td>{entry.action}</td>
            <td>{entry.resourceType}{entry.resourceId ? ` · ${entry.resourceId.slice(0, 18)}` : ''}</td>
            <td><code>{JSON.stringify(entry.details).slice(0, 140)}</code></td>
          </tr>)}</tbody>
        </table></div>}
    <div className="audit-pager">
      <button type="button" className="btn ghost" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - limit))}>Previous</button>
      <small>{total === 0 ? '0' : `${offset + 1}–${Math.min(offset + limit, total)}`} of {total}</small>
      <button type="button" className="btn ghost" disabled={offset + limit >= total || loading} onClick={() => setOffset(offset + limit)}>Next</button>
    </div>
  </section>;
}

export default function RiskPage() {
  const { role } = useAuth();
  const { data, online, busy, toggleAutomation, toggleKillSwitch, resetBreaker, actionError } = useAccount();
  const canControl = ['OWNER', 'ADMIN', 'OPERATOR'].includes(role);
  const canAudit = ['OWNER', 'ADMIN'].includes(role);
  const killSwitch = data.risk?.active ?? false;
  const automation = data.automation;
  const reconciliation = data.reconciliation;
  const breakers = data.breakers;
  const disabled = !online || busy !== null || !canControl;

  return <>
    <PageHeader eyebrow="Safety" title="Risk &amp; Safety" subtitle="Kill switch, strategy runner, persisted risk breakers, ledger reconciliation and the editable per-account paper risk policy."
      actions={<Link to="/" className="btn ghost"><Building2 size={14} /> Back to the floor</Link>} />

    {actionError && <p className="inline-error" role="alert">{actionError}</p>}

    <div className="two-col">
      <div className="stack">
        <section className="card">
          <div className="card-head"><div><strong>Risk breakers</strong><span>Persisted in PostgreSQL · active breakers block new paper orders and fills until an operator resets them</span></div>
            <em className={`tag ${breakers?.breakers.some(item => item.active) ? 'warn' : 'ok'}`}>{breakers?.breakers.some(item => item.active) ? 'BREAKER ACTIVE' : 'ALL CLEAR'}</em>
          </div>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Breaker</th><th>State</th><th>Reason</th><th>Tripped</th><th>Action</th></tr></thead>
            <tbody>{(breakers?.breakers ?? []).map(item => <tr key={item.breaker} className={item.active ? 'breaker-active' : ''}>
              <td><strong>{item.breaker}</strong></td>
              <td><em className={`tag ${item.active ? 'warn' : 'ok'}`}>{item.active ? 'ACTIVE' : 'CLEAR'}</em></td>
              <td>{item.reason ?? '—'}</td>
              <td>{item.trippedAt ? new Date(item.trippedAt).toLocaleString() : '—'}</td>
              <td>{item.active && <button type="button" className="btn ghost" disabled={disabled}
                onClick={() => { if (window.confirm(`Reset breaker ${item.breaker}? New orders will be checked against the risk policy again.`)) void resetBreaker(item.breaker); }}>
                <RotateCcw size={13} /> Reset</button>}</td>
            </tr>)}</tbody>
          </table></div>
          {(breakers?.history.length ?? 0) > 0 && <details className="breaker-history">
            <summary>Breaker history ({breakers?.history.length ?? 0} recent events)</summary>
            <ul>{breakers?.history.slice(0, 10).map((event, index) => <li key={`${event.breaker}-${event.createdAt}-${index}`}>
              <strong>{event.action}</strong> {event.breaker} · {new Date(event.createdAt).toLocaleString()}{event.reason ? ` · ${event.reason}` : ''}
            </li>)}</ul>
          </details>}
        </section>
        <RiskPolicyPanel />
        <section className="card">
          <div className="card-head"><div><strong>Reconciliation report</strong><span>{reconciliation ? `Checked ${new Date(reconciliation.checkedAt).toLocaleString()}` : 'Pending first check'}</span></div>
            <em className={`tag ${reconciliation?.reconciled ? 'ok' : 'warn'}`}>{reconciliation ? (reconciliation.reconciled ? 'RECONCILED' : `${reconciliation.issueCount} ISSUE(S)`) : 'PENDING'}</em>
          </div>
          <p className="muted">Reconciliation compares orders, fills, the cash ledger, positions and balances independently. While drift exists, new paper orders fail closed and fills are blocked.</p>
          {reconciliation && reconciliation.issues.length > 0
            ? <div className="table-wrap"><table className="data-table">
              <thead><tr><th>Code</th><th>Subject</th><th>Expected</th><th>Actual</th></tr></thead>
              <tbody>{reconciliation.issues.map((issue, index) => <tr key={`${issue.code}-${index}`}>
                <td>{issue.code}</td><td>{issue.subject}</td><td>{String(issue.expected)}</td><td>{String(issue.actual)}</td>
              </tr>)}</tbody>
            </table></div>
            : <p className="empty-state">No drift detected. Ledger, orders, fills, cash and positions agree.</p>}
        </section>
      </div>

      <aside className="stack">
        <section className="card">
          <div className="card-head"><div><strong>Emergency controls</strong><span>Operator, admin or owner role required</span></div></div>
          <div className="control-rows">
            <div className="control-row">
              <span><strong>Account kill switch</strong><small>{killSwitch ? 'Active: new paper orders are rejected and pending orders are cancelled.' : 'Inactive: paper risk checks remain enforced on every order.'}</small></span>
              <button type="button" className={killSwitch ? 'btn warn' : 'btn danger'} disabled={disabled} onClick={() => void toggleKillSwitch()}>
                <ShieldAlert size={14} /> {killSwitch ? 'Resume paper' : 'Activate kill switch'}
              </button>
            </div>
            <div className="control-row">
              <span><strong>Strategy runner</strong><small>{automation?.running ? `Running in PAPER mode · ${automation.cycles} cycles · ${automation.ordersSubmitted} orders submitted` : 'Stopped. Agents do not submit automated orders.'}</small></span>
              <button type="button" className={automation?.running ? 'btn danger' : 'btn primary'} disabled={disabled} onClick={() => void toggleAutomation()}>
                {automation?.running ? <Pause size={14} /> : <Play size={14} />} {automation?.running ? 'Stop bots' : 'Start bots'}
              </button>
            </div>
            {automation?.lastError && <p className="inline-error">{automation.lastError}</p>}
          </div>
        </section>
        <section className="card safety-card">
          <strong><ShieldCheck size={15} /> Paper safety guarantees</strong>
          <ul>
            <li>Live trading is disabled in code and configuration. No UI or AI output can enable it.</li>
            <li>Risk checks run inside the same database transaction that locks the account balance row.</li>
            <li>Kill switch, policy edits and order submissions serialize on that lock, so a flip blocks the next fill.</li>
            <li>Loss, drawdown, order-rate, execution-error and stale-data trip breakers stay active across restarts until reset.</li>
            <li>Stopping automation advances its run generation, so orders and fills from the stopped run are rejected even if they were already in flight.</li>
            <li>Each order and fill records its risk decision, and every change is written to the audit log.</li>
            <li>All fills are simulated. Returns do not prove future profitability.</li>
          </ul>
        </section>
        <section className="card">
          <div className="card-head"><div><strong>Runner status</strong><span>Account-scoped automation</span></div><Activity size={15} /></div>
          <dl className="detail-list">
            <dt>State</dt><dd>{automation?.running ? 'RUNNING' : 'STOPPED'}</dd>
            <dt>Market source</dt><dd>{automation?.marketSource ?? '—'}</dd>
            <dt>Cycles</dt><dd>{automation?.cycles ?? 0}</dd>
            <dt>Signals</dt><dd>{automation?.signals ?? 0}</dd>
            <dt>Orders submitted</dt><dd>{automation?.ordersSubmitted ?? 0}</dd>
            <dt>Last cycle</dt><dd>{automation?.lastCycleAt ? new Date(automation.lastCycleAt).toLocaleTimeString() : '—'}</dd>
          </dl>
        </section>
      </aside>
    </div>
    {canAudit && <AuditJournal online={online} />}
  </>;
}

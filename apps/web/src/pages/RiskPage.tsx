import { Link } from 'react-router-dom';
import { Activity, Building2, Pause, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { RiskPolicyPanel } from '../components/RiskPolicyPanel';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';

export default function RiskPage() {
  const { role } = useAuth();
  const { data, online, busy, toggleAutomation, toggleKillSwitch, actionError } = useAccount();
  const canControl = ['OWNER', 'ADMIN', 'OPERATOR'].includes(role);
  const killSwitch = data.risk?.active ?? false;
  const automation = data.automation;
  const reconciliation = data.reconciliation;
  const disabled = !online || busy !== null || !canControl;

  return <>
    <PageHeader eyebrow="Safety" title="Risk &amp; Safety" subtitle="Kill switch, strategy runner, ledger reconciliation and the editable per-account paper risk policy."
      actions={<Link to="/" className="btn ghost"><Building2 size={14} /> Back to the floor</Link>} />

    {actionError && <p className="inline-error" role="alert">{actionError}</p>}

    <div className="two-col">
      <div className="stack">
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
  </>;
}

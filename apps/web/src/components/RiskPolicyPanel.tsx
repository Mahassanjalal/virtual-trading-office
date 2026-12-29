import { useEffect, useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import type { ApiRiskPolicyInput } from '../api';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';

type FieldKey = keyof ApiRiskPolicyInput;

const FIELDS: Array<{ key: FieldKey; label: string; hint: string; step?: number; minutes?: boolean }> = [
  { key: 'maxOrderNotionalUsd', label: 'Max order notional (USD)', hint: 'Largest single paper order.', step: 1 },
  { key: 'maxOrdersPerDay', label: 'Max orders per day', hint: 'Daily accepted-order cap.', step: 1 },
  { key: 'dailyLossLimitUsd', label: 'Daily loss limit (USD)', hint: 'Blocks new orders when equity falls this far below starting cash.', step: 1 },
  { key: 'maxSymbolExposureUsd', label: 'Max symbol exposure (USD)', hint: 'Total open BUY exposure per symbol.', step: 1 },
  { key: 'maxPortfolioExposureUsd', label: 'Max portfolio exposure (USD)', hint: 'Total open exposure across all symbols.', step: 1 },
  { key: 'maxAgentExposureUsd', label: 'Max agent exposure (USD)', hint: 'Open exposure for one agent.', step: 1 },
  { key: 'maxDailyDrawdownPct', label: 'Max daily drawdown (%)', hint: 'Blocks new orders at this drawdown from starting cash.', step: 0.1 },
  { key: 'maxOrdersInWindow', label: 'Max orders in rolling window', hint: 'Order-rate limit for new orders.', step: 1 },
  { key: 'orderRateWindowMs', label: 'Order-rate window (minutes)', hint: 'Length of the rolling order-rate window.', step: 1, minutes: true },
  { key: 'maxExecutionErrorsInWindow', label: 'Max execution errors in window', hint: 'Breaker after repeated failed fills.', step: 1 },
  { key: 'executionErrorWindowMs', label: 'Execution-error window (minutes)', hint: 'Length of the execution-error breaker window.', step: 1, minutes: true },
];

function toForm(policy: ApiRiskPolicyInput): Record<FieldKey, string> {
  const form = {} as Record<FieldKey, string>;
  for (const field of FIELDS) {
    const value = policy[field.key];
    form[field.key] = String(field.minutes ? value / 60000 : value);
  }
  return form;
}

export function RiskPolicyPanel() {
  const { role } = useAuth();
  const { data, online, busy, updateRiskPolicy, actionError, clearActionError } = useAccount();
  const policy = data.policy;
  const canEdit = ['OWNER', 'ADMIN'].includes(role);
  const [form, setForm] = useState<Record<FieldKey, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (policy) setForm(toForm(policy));
  }, [policy?.accountId, policy?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!form) return;
    setError(null);
    setNotice(null);
    clearActionError();
    const input = {} as ApiRiskPolicyInput;
    for (const field of FIELDS) {
      const raw = Number(form[field.key]);
      if (!Number.isFinite(raw)) { setError(`${field.label} must be a number.`); return; }
      input[field.key] = field.minutes ? raw * 60000 : raw;
    }
    const saved = await updateRiskPolicy(input);
    if (saved) setNotice('Policy saved. New orders and pending fills use it inside their next locked transaction.');
  }

  if (!policy || !form) return <section className="card"><p className="empty-state">Loading account risk policy…</p></section>;

  return <section className="card">
    <div className="card-head">
      <div><strong><ShieldCheck size={15} /> Account risk policy</strong><span>Editable per account · version {policy.version} · updated {new Date(policy.updatedAt).toLocaleString()}</span></div>
      <em className="tag">PAPER ONLY</em>
    </div>
    <p className="muted">Every order submit and pending-order fill re-reads this policy and the account snapshot inside the locked database transaction. Lower a limit to make the account stricter; live trading is always disabled.</p>
    <div className="risk-grid">
      {FIELDS.map(field => <label key={field.key} className="risk-field">
        <span>{field.label}</span>
        <input type="number" step={field.step ?? 1} min={0} value={form[field.key]}
          disabled={!canEdit || !online || busy !== null}
          onChange={event => setForm(current => current ? { ...current, [field.key]: event.target.value } : current)} />
        <small>{field.hint}</small>
      </label>)}
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {actionError && <p className="inline-error" role="alert">{actionError}</p>}
    {notice && <p className="inline-notice" role="status">{notice}</p>}
    <div className="risk-actions">
      {canEdit
        ? <button type="button" className="btn primary" disabled={!online || busy !== null} onClick={() => void save()}>
          <Save size={14} /> {busy === 'risk-policy' ? 'Saving…' : 'Save risk policy'}
        </button>
        : <small className="muted">Only an owner or administrator can edit the risk policy.</small>}
      {policy.updatedByUserId && <small className="muted">Last edited by user {policy.updatedByUserId}</small>}
    </div>
  </section>;
}

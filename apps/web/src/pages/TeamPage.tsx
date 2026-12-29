import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { MemberManagementPanel } from '../MemberManagementPanel';

export default function TeamPage() {
  const { role, userId, accountId, createPaperAccount, signOut } = useAuth();
  const { online, data } = useAccount();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function provision() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createPaperAccount();
      setNotice(created);
      await signOut();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Paper account provisioning failed.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageHeader eyebrow="Account" title="Team" subtitle="Account-scoped users, roles and paper account provisioning." />
    <div className="two-col">
      <div>
        <MemberManagementPanel online={online} role={role} userId={userId} />
        {role === 'OWNER' && <section className="card">
          <div className="card-head"><div><strong>Provision a new paper account</strong><span>Creates an isolated paper account with its own cash, agents, policy and ledger.</span></div></div>
          <p className="muted">Use a separate account ID at sign-in to switch to the new account. Paper mode only.</p>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {notice && <p className="inline-notice" role="status">New paper account created: <strong>{notice}</strong>. Sign in again with this account ID.</p>}
          <button type="button" className="btn primary" disabled={!online || busy} onClick={() => void provision()}>
            <Building2 size={14} /> {busy ? 'Creating…' : 'Create paper account'}
          </button>
        </section>}
      </div>
      <aside className="card">
        <div className="card-head"><div><strong>Current session</strong><span>What this login can do</span></div></div>
        <dl className="detail-list">
          <dt>Account</dt><dd>{accountId}</dd>
          <dt>Your role</dt><dd>{role}</dd>
          <dt>Agents</dt><dd>{data.agents.length}</dd>
          <dt>Risk policy</dt><dd>{data.policy ? `v${data.policy.version}` : 'Default'}</dd>
          <dt>Trading mode</dt><dd>PAPER · live execution disabled</dd>
        </dl>
      </aside>
    </div>
  </>;
}

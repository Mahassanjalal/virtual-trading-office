import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Activity, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

export default function LoginPage() {
  const { token, message, signIn, setMessage } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (token) return <Navigate to="/" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await signIn(email, password, accountId);
      navigate('/', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  }

  return <main className="login-page">
    <section className="login-card">
      <div className="login-brand"><span className="brand-mark"><Activity size={18} /></span><span>VIRTUAL TRADING OFFICE</span></div>
      <h1>Sign in to your paper account</h1>
      <p className="login-lead">Authentication is required. All orders, fills and balances stay in paper mode; live execution is disabled.</p>
      {(message || error) && <p role="alert" className="login-error">{error ?? message}</p>}
      <form onSubmit={submit} className="login-form">
        <label>Email
          <input type="email" required autoComplete="username" value={email}
            onChange={event => { setEmail(event.target.value); setMessage(null); }} />
        </label>
        <label>Paper account ID <small>Leave blank to use the default account.</small>
          <input type="text" value={accountId} onChange={event => setAccountId(event.target.value)}
            placeholder="default-paper or paper-[UUID]" />
        </label>
        <label>Password
          <input type="password" required autoComplete="current-password" value={password}
            onChange={event => setPassword(event.target.value)} />
        </label>
        <button type="submit" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <ul className="login-points">
        <li><Lock size={14} /> Account-scoped sessions with role-based access.</li>
        <li><ShieldCheck size={14} /> Independent risk checks and ledger reconciliation on every order.</li>
      </ul>
    </section>
  </main>;
}

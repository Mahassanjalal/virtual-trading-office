import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { vtoApi } from '../api';

export interface AuthSession { token: string; role: string; accountId: string; userId: string; }
const EMPTY_SESSION: AuthSession = { token: '', role: '', accountId: '', userId: '' };

function readSession(): AuthSession {
  try {
    return {
      token: sessionStorage.getItem('vto_access_token') ?? '',
      role: sessionStorage.getItem('vto_role') ?? '',
      accountId: sessionStorage.getItem('vto_account_id') ?? '',
      userId: sessionStorage.getItem('vto_user_id') ?? '',
    };
  } catch { return EMPTY_SESSION; }
}

interface AuthContextValue extends AuthSession {
  message: string | null;
  signIn: (email: string, password: string, accountId?: string) => Promise<void>;
  signOut: () => Promise<void>;
  createPaperAccount: () => Promise<string>;
  expireSession: (message: string) => void;
  setMessage: (message: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession>(readSession);
  const [message, setMessage] = useState<string | null>(null);

  const signIn = useCallback(async (email: string, password: string, accountId?: string) => {
    const created = await vtoApi.login(email, password, accountId?.trim() || undefined);
    setSession({
      token: created.accessToken, role: created.user.role,
      accountId: created.user.accountId, userId: created.user.userId,
    });
    setMessage(null);
  }, []);

  const signOut = useCallback(async () => {
    try { await vtoApi.logout(); } catch { /* the session may already be revoked */ }
    finally { vtoApi.clearSession(); setSession(EMPTY_SESSION); }
  }, []);

  const createPaperAccount = useCallback(async () => {
    const account = await vtoApi.createPaperAccount();
    return account.accountId;
  }, []);

  const expireSession = useCallback((reason: string) => {
    vtoApi.clearSession();
    setSession(EMPTY_SESSION);
    setMessage(reason);
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    ...session, message, signIn, signOut, createPaperAccount, expireSession, setMessage,
  }), [session, message, signIn, signOut, createPaperAccount, expireSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}

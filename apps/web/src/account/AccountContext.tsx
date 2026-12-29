import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  vtoApi, ApiRequestError, type ApiAgent, type ApiAutomationStatus, type ApiEvent, type ApiMarketSnapshot,
  type ApiPaperOrder, type ApiPortfolio, type ApiReconciliation, type ApiRiskPolicy, type ApiRiskPolicyInput,
  type ApiRiskStatus, type ApiBreakersView,
} from '../api';
import { useAuth } from '../auth/AuthContext';

const REFRESH_MS = 5000;

export interface AccountData {
  risk: ApiRiskStatus | null;
  agents: ApiAgent[];
  portfolio: ApiPortfolio | null;
  events: ApiEvent[];
  market: ApiMarketSnapshot | null;
  automation: ApiAutomationStatus | null;
  reconciliation: ApiReconciliation | null;
  policy: ApiRiskPolicy | null;
  orders: ApiPaperOrder[];
  breakers: ApiBreakersView | null;
}

const EMPTY_DATA: AccountData = {
  risk: null, agents: [], portfolio: null, events: [], market: null,
  automation: null, reconciliation: null, policy: null, orders: [], breakers: null,
};

interface AccountContextValue {
  data: AccountData;
  online: boolean;
  error: string | null;
  actionError: string | null;
  busy: string | null;
  lastSyncedAt: number | null;
  refresh: () => Promise<void>;
  clearActionError: () => void;
  toggleKillSwitch: () => Promise<void>;
  toggleAutomation: () => Promise<void>;
  setAgentStatus: (agentId: string, status: ApiAgent['status']) => Promise<boolean>;
  updateRiskPolicy: (input: ApiRiskPolicyInput) => Promise<boolean>;
  resetBreaker: (breaker: string) => Promise<boolean>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const { token, expireSession } = useAuth();
  const [data, setData] = useState<AccountData>(EMPTY_DATA);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const [risk, agents, portfolio, events, quotes, runner, ledger, policy, orders, breakers] = await Promise.all([
        vtoApi.riskStatus(), vtoApi.agents(), vtoApi.portfolio(), vtoApi.events(),
        vtoApi.market(), vtoApi.automation(), vtoApi.reconciliation(), vtoApi.riskPolicy(), vtoApi.orders(), vtoApi.riskBreakers(),
      ]);
      if (!mounted.current) return;
      setData({ risk, agents, portfolio, events, market: quotes, automation: runner, reconciliation: ledger, policy, orders, breakers });
      setOnline(true);
      setError(null);
      setLastSyncedAt(Date.now());
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ApiRequestError && caught.status === 401) {
        expireSession('Your session expired or was revoked. Please sign in again.');
        return;
      }
      setError(caught instanceof Error ? caught.message : 'The account API is unavailable.');
      setOnline(false);
    }
  }, [token, expireSession]);

  useEffect(() => {
    if (!token) {
      setData(EMPTY_DATA);
      setOnline(false);
      setLastSyncedAt(null);
      return;
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [token, refresh]);

  const runAction = useCallback(async (label: string, action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(label);
    setActionError(null);
    try {
      await action();
      await refresh();
      return true;
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 401) {
        expireSession('Your session expired or was revoked. Please sign in again.');
        return false;
      }
      setActionError(caught instanceof Error ? caught.message : 'The action failed.');
      return false;
    } finally {
      if (mounted.current) setBusy(null);
    }
  }, [refresh, expireSession]);

  const toggleKillSwitch = useCallback(async () => {
    await runAction('kill-switch', async () => {
      if (data.risk?.active) await vtoApi.resume();
      else await vtoApi.killSwitch();
    });
  }, [runAction, data.risk?.active]);

  const toggleAutomation = useCallback(async () => {
    await runAction('automation', async () => {
      if (data.automation?.running) await vtoApi.stopAutomation();
      else await vtoApi.startAutomation();
    });
  }, [runAction, data.automation?.running]);

  const setAgentStatus = useCallback(async (agentId: string, status: ApiAgent['status']) => {
    return runAction('agent:' + agentId, async () => { await vtoApi.setAgentStatus(agentId, status); });
  }, [runAction]);

  const updateRiskPolicy = useCallback(async (input: ApiRiskPolicyInput) => {
    return runAction('risk-policy', async () => {
      const policy = await vtoApi.updateRiskPolicy(input);
      if (mounted.current) setData(current => ({ ...current, policy }));
    });
  }, [runAction]);

  const resetBreaker = useCallback(async (breaker: string) => {
    return runAction('breaker:' + breaker, async () => { await vtoApi.resetRiskBreaker(breaker); });
  }, [runAction]);

  const clearActionError = useCallback(() => setActionError(null), []);

  const value = useMemo<AccountContextValue>(() => ({
    data, online, error, actionError, busy, lastSyncedAt, refresh, clearActionError,
    toggleKillSwitch, toggleAutomation, setAgentStatus, updateRiskPolicy, resetBreaker,
  }), [data, online, error, actionError, busy, lastSyncedAt, refresh, clearActionError,
    toggleKillSwitch, toggleAutomation, setAgentStatus, updateRiskPolicy, resetBreaker]);

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error('useAccount must be used inside AccountProvider.');
  return value;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';

export interface ApiAgent {
  id: string; name: string; symbol: string; strategy: string;
  status: 'ACTIVE' | 'WATCHING' | 'PAUSED' | 'STOPPED'; riskBudgetUsd: number;
}
export interface ApiPortfolio {
  mode: 'PAPER'; currency: 'USD'; startingCash: number; cash: number; equity: number;
  realizedPnl: number; unrealizedPnl: number; fees: number; openPositions: number;
  ordersToday: number; dailyLossLimitUsd: number;
}
export interface ApiEvent {
  id: string; type: string; agentId?: string; message: string; timestamp: string;
  source: 'SYSTEM' | 'PAPER_ENGINE'; mode: 'PAPER';
}
export interface ApiHealth {
  status: 'ok' | 'degraded'; mode: 'PAPER'; liveTradingEnabled: false;
  killSwitchActive: boolean; uptimeSeconds: number; storage: 'IN_MEMORY';
}
async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`VTO API ${response.status} ${response.statusText}`);
  return response.json() as Promise<T>;
}
async function post(path: string): Promise<void> {
  const response = await fetch(`${API_BASE}${path}`, { method: 'POST' });
  if (!response.ok) throw new Error(`VTO API ${response.status} ${response.statusText}`);
}
export const vtoApi = {
  health: () => get<ApiHealth>('/health'),
  killSwitch: () => post('/risk/kill-switch'),
  resume: () => post('/risk/resume'),
  agents: () => get<ApiAgent[]>('/agents'),
  portfolio: () => get<ApiPortfolio>('/portfolio'),
  events: () => get<ApiEvent[]>('/events'),
};

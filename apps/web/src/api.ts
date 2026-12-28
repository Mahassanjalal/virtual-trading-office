const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';
export interface ApiAgent { id: string; name: string; symbol: string; strategy: string; status: 'ACTIVE' | 'WATCHING' | 'PAUSED' | 'STOPPED'; riskBudgetUsd: number; }
export interface ApiPosition { agentId?:string; symbol:string; quantity:number; averageEntryPrice:number; markPrice:number; marketValueUsd:number; unrealizedPnlUsd:number; }
export interface ApiPortfolio { mode: 'PAPER'; currency: 'USD'; startingCash: number; cash: number; equity: number; realizedPnl: number; unrealizedPnl: number; fees: number; openPositions: number; ordersToday: number; dailyLossLimitUsd: number; positions: ApiPosition[]; }
export interface ApiEvent { id: string; type: string; agentId?: string; message: string; timestamp: string; source: 'SYSTEM' | 'PAPER_ENGINE'; mode: 'PAPER'; }
export interface ApiMarketQuote { symbol:string; price:number; change24hPct:number; source:'SIMULATED'; updatedAt:string; tickCount:number; }
export interface ApiMarketSnapshot { source:'SIMULATED'; status:'RUNNING'|'STOPPED'; tickIntervalMs:number; quotes:ApiMarketQuote[]; lastUpdatedAt:string; }
export interface ApiAutomationStatus { running:boolean; mode:'PAPER'; marketSource:'SIMULATED'; intervalMs:number; cycles:number; signals:number; ordersSubmitted:number; lastCycleAt?:string; lastError?:string; }
export interface ApiHealth { status: 'ok' | 'degraded'; mode: 'PAPER'; liveTradingEnabled: false; killSwitchActive: boolean; uptimeSeconds: number; storage: 'IN_MEMORY' | 'POSTGRES'; }
async function get<T>(path: string): Promise<T> { const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } }); if (!response.ok) throw new Error(`VTO API ${response.status} ${response.statusText}`); return response.json() as Promise<T>; }
async function post<T>(path: string): Promise<T> { const response = await fetch(`${API_BASE}${path}`, { method: 'POST' }); if (!response.ok) throw new Error(`VTO API ${response.status} ${response.statusText}`); return response.json() as Promise<T>; }
async function postJson<T>(path: string, body: unknown): Promise<T> { const response = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }); if (!response.ok) { const detail = await response.json().catch(() => null) as { message?: string | string[] } | null; throw new Error(Array.isArray(detail?.message) ? detail.message.join('; ') : detail?.message ?? `VTO API ${response.status} ${response.statusText}`); } return response.json() as Promise<T>; }
async function patch<T>(path: string, body: unknown): Promise<T> { const response = await fetch(`${API_BASE}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!response.ok) throw new Error(`VTO API ${response.status} ${response.statusText}`); return response.json() as Promise<T>; }
export interface BacktestResult { runId:string; createdAt:string; strategy:string; candles:number; trades:{side:'BUY'|'SELL';timestamp:string;price:number;quantity:number;feeUsd:number;pnlUsd:number}[]; startingCashUsd:number; endingEquityUsd:number; totalReturnPct:number; maxDrawdownPct:number; winRatePct:number; profitFactor:number|null; feesUsd:number; exposurePct:number; assumptions:string[]; }
export const vtoApi = {
  health: () => get<ApiHealth>('/health'), killSwitch: () => post<{ active: true; message: string }>('/risk/kill-switch'),
  resume: () => post<{ active: false; message: string }>('/risk/resume'), agents: () => get<ApiAgent[]>('/agents'),
  portfolio: () => get<ApiPortfolio>('/portfolio'), events: () => get<ApiEvent[]>('/events'), market: () => get<ApiMarketSnapshot>('/market'),
  automation: () => get<ApiAutomationStatus>('/automation/status'), startAutomation: () => post<ApiAutomationStatus>('/automation/start'),
  stopAutomation: () => post<ApiAutomationStatus>('/automation/stop'),
  runBacktest: (input: { strategy:string; candles:{timestamp:string;open:number;high:number;low:number;close:number;volume?:number}[]; options?:{startingCashUsd?:number;feeRate?:number;slippageBps?:number;positionFraction?:number;warmupCandles?:number} }) => postJson<BacktestResult>('/backtests', input),
  setAgentStatus: (id: string, status: ApiAgent['status']) => patch<ApiAgent>(`/agents/${id}/status`, { status }),
};

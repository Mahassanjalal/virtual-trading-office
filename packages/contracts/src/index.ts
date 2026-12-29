export type AgentStatus = 'ACTIVE' | 'WATCHING' | 'PAUSED' | 'STOPPED';
export type TradingMode = 'DEMO' | 'PAPER' | 'SHADOW' | 'LIVE';
export type OrderSide = 'BUY' | 'SELL';
export type OrderStatus = 'PENDING' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'REJECTED';
export type RiskReason = 'KILL_SWITCH_ACTIVE' | 'LIVE_MODE_DISABLED' | 'UNKNOWN_SYMBOL' | 'INVALID_QUANTITY' | 'INVALID_PRICE' | 'ORDER_NOTIONAL_LIMIT' | 'DAILY_ORDER_LIMIT' | 'DAILY_LOSS_LIMIT' | 'STALE_MARKET_DATA' | 'INVALID_RISK_CONTEXT' | 'SYMBOL_EXPOSURE_LIMIT' | 'PORTFOLIO_EXPOSURE_LIMIT' | 'AGENT_EXPOSURE_LIMIT' | 'DRAWDOWN_LIMIT' | 'ORDER_RATE_LIMIT' | 'EXECUTION_ERROR_BREAKER' | 'PERSISTED_BREAKER_ACTIVE' | 'AUTOMATION_STOPPED' | 'MEMBERSHIP_REVOKED';
export interface StrategyParameters { fastEmaPeriod?:number; slowEmaPeriod?:number; breakoutLookback?:number; rsiPeriod?:number; rsiOversold?:number; rsiOverbought?:number; momentumLookback?:number; momentumThresholdPct?:number; atrPeriod?:number; minTrendGapPct?:number; maxAtrPct?:number; }
export interface TradingAgent { id:string; name:string; symbol:string; strategy:string; strategyParameters:StrategyParameters; strategyConfigVersion:number; status:AgentStatus; riskBudgetUsd:number; createdAt:string; updatedAt:string; }
export interface OrderProposal { agentId?:string; symbol:string; side:OrderSide; quantity:number; limitPrice:number; idempotencyKey:string; orderType?:'MARKET'|'LIMIT'; timeInForce?:'IOC'|'GTC'|'FOK'; }
export interface RiskDecision { approved:boolean; reasons:RiskReason[]; checkedAt:string; }
export interface PaperOrder { id:string; proposal:OrderProposal; status:OrderStatus; mode:'PAPER'; notionalUsd:number; feesUsd:number; fillPrice:number|null; filledQuantity?:number; risk:RiskDecision; createdAt:string; }
export interface PortfolioPosition { agentId?:string; symbol:string; quantity:number; averageEntryPrice:number; markPrice:number; marketValueUsd:number; unrealizedPnlUsd:number; }
export interface PortfolioSnapshot { mode:'PAPER'; currency:'USD'; startingCash:number; cash:number; equity:number; realizedPnl:number; unrealizedPnl:number; fees:number; openPositions:number; ordersToday:number; dailyLossLimitUsd:number; positions:PortfolioPosition[]; }
export interface OfficeEvent { id:string; type:string; agentId?:string; message:string; timestamp:string; source:'SYSTEM'|'PAPER_ENGINE'; mode:'PAPER'; }
export interface SystemStatus { status:'ok'|'degraded'; mode:'PAPER'; liveTradingEnabled:false; killSwitchActive:boolean; uptimeSeconds:number; storage:'IN_MEMORY'|'POSTGRES'; }
export interface CreateAgentInput { name:string; symbol:string; strategy:string; strategyParameters?:StrategyParameters; riskBudgetUsd?:number; }
export type MarketDataSource='BINANCE'|'SIMULATED';
export type MarketDataStatus='CONNECTING'|'RUNNING'|'STALE';
export interface MarketQuote { symbol:string; price:number; change24hPct:number; source:MarketDataSource; updatedAt:string; tickCount:number; }
export interface MarketSnapshot { source:MarketDataSource; status:MarketDataStatus; tickIntervalMs:number; quotes:MarketQuote[]; lastUpdatedAt:string; lastError?:string; }
export interface MarketTick { symbol:string; price:number; timestamp:string; }
export interface StrategySignal { action:'BUY'|'SELL'|'HOLD'; strategy:string; reason:string; indicatorValue?:number; }
export interface AutomationStatus { running:boolean; mode:'PAPER'; marketSource:MarketDataSource; intervalMs:number; cycles:number; signals:number; ordersSubmitted:number; lastCycleAt?:string; lastError?:string; }

import type { OrderProposal, RiskDecision, RiskReason, StrategySignal } from '@vto/contracts';

export const PAPER_SYMBOL_ALLOWLIST = ['BTC/USD', 'ETH/USD', 'SOL/USD'] as const;
export const PAPER_MAX_ORDER_NOTIONAL_USD = 500;
export const PAPER_MAX_ORDERS_PER_DAY = 100;
export const PAPER_STARTING_CASH_USD = 10_000;
export const PAPER_DAILY_LOSS_LIMIT_USD = 500;
export const PAPER_FEE_RATE = 0.001;
export const PAPER_MAX_SYMBOL_EXPOSURE_USD = 2_000;
export const PAPER_MAX_PORTFOLIO_EXPOSURE_USD = 5_000;
export const PAPER_MAX_AGENT_EXPOSURE_USD = 500;
export const PAPER_MAX_DAILY_DRAWDOWN_PCT = 10;
export const PAPER_MAX_ORDERS_IN_WINDOW = 20;
export const PAPER_ORDER_RATE_WINDOW_MS = 5 * 60 * 1000;
export const PAPER_MAX_EXECUTION_ERRORS_IN_WINDOW = 5;
export const PAPER_EXECUTION_ERROR_WINDOW_MS = 10 * 60 * 1000;

export interface RiskContext {
  killSwitchActive: boolean;
  liveTradingEnabled: false;
  ordersToday: number;
  dailyLossUsd: number;
  /** Editable per-account policy limits. Defaults apply when omitted. */
  maxOrderNotionalUsd?: number;
  maxOrdersPerDay?: number;
  dailyLossLimitUsd?: number;
  /** Optional limits are supplied by the authoritative account policy snapshot. */
  marketDataFresh?: boolean;
  currentSymbolExposureUsd?: number;
  maxSymbolExposureUsd?: number;
  currentPortfolioExposureUsd?: number;
  maxPortfolioExposureUsd?: number;
  currentAgentExposureUsd?: number;
  maxAgentExposureUsd?: number;
  dailyDrawdownPct?: number;
  maxDailyDrawdownPct?: number;
  ordersInWindow?: number;
  maxOrdersInWindow?: number;
  executionErrorsInWindow?: number;
  maxExecutionErrorsInWindow?: number;
  /** Breakers persisted for the account that an operator has not reset. */
  activeBreakers?: string[];
}

export const PAPER_BREAKERS = ['DAILY_LOSS', 'DRAWDOWN', 'ORDER_RATE', 'EXECUTION_ERRORS', 'STALE_MARKET_DATA'] as const;
export type PaperBreaker = (typeof PAPER_BREAKERS)[number];

/** Risk reasons that trip a persisted account breaker. */
export function breakerForReason(reason: RiskReason): PaperBreaker | null {
  switch (reason) {
    case 'DAILY_LOSS_LIMIT': return 'DAILY_LOSS';
    case 'DRAWDOWN_LIMIT': return 'DRAWDOWN';
    case 'ORDER_RATE_LIMIT': return 'ORDER_RATE';
    case 'EXECUTION_ERROR_BREAKER': return 'EXECUTION_ERRORS';
    case 'STALE_MARKET_DATA': return 'STALE_MARKET_DATA';
    default: return null;
  }
}

export function isPaperBreaker(value: string): value is PaperBreaker {
  return (PAPER_BREAKERS as readonly string[]).includes(value);
}
export function evaluatePaperOrder(proposal: OrderProposal, context: RiskContext): RiskDecision {
  const reasons: RiskReason[] = [];
  if (context.killSwitchActive) reasons.push('KILL_SWITCH_ACTIVE');
  if (context.liveTradingEnabled !== false) reasons.push('LIVE_MODE_DISABLED');
  if (!(PAPER_SYMBOL_ALLOWLIST as readonly string[]).includes(proposal.symbol)) reasons.push('UNKNOWN_SYMBOL');
  if (!Number.isFinite(proposal.quantity) || proposal.quantity <= 0) reasons.push('INVALID_QUANTITY');
  if (!Number.isFinite(proposal.limitPrice) || proposal.limitPrice <= 0) reasons.push('INVALID_PRICE');
  const maxOrderNotionalUsd = context.maxOrderNotionalUsd ?? PAPER_MAX_ORDER_NOTIONAL_USD;
  const maxOrdersPerDay = context.maxOrdersPerDay ?? PAPER_MAX_ORDERS_PER_DAY;
  const dailyLossLimitUsd = context.dailyLossLimitUsd ?? PAPER_DAILY_LOSS_LIMIT_USD;
  const notional = proposal.quantity * proposal.limitPrice;
  if (!Number.isFinite(notional) || notional > maxOrderNotionalUsd) reasons.push('ORDER_NOTIONAL_LIMIT');
  if (context.ordersToday >= maxOrdersPerDay) reasons.push('DAILY_ORDER_LIMIT');
  if (!Number.isFinite(context.dailyLossUsd) || context.dailyLossUsd >= dailyLossLimitUsd) reasons.push('DAILY_LOSS_LIMIT');

  // Optional extended context must be complete and finite. A partially supplied
  // pair (current or max) fails closed instead of silently skipping the check.
  const isCount = (value: number | undefined) => value === undefined || (Number.isFinite(value) && value >= 0);
  const pairValid = (current: number | undefined, max: number | undefined, positiveMax = false) => {
    if (current === undefined && max === undefined) return true;
    if (current === undefined || max === undefined) return false;
    if (!Number.isFinite(current) || current < 0 || !Number.isFinite(max) || max < 0) return false;
    return positiveMax ? max > 0 : true;
  };
  const positiveLimit = (value: number | undefined) => value === undefined || (Number.isFinite(value) && value > 0);
  const invalidContext = !isCount(context.ordersToday) || !Number.isFinite(context.dailyLossUsd)
    || !positiveLimit(context.maxOrderNotionalUsd) || !positiveLimit(context.maxOrdersPerDay) || !positiveLimit(context.dailyLossLimitUsd)
    || (context.maxOrdersPerDay !== undefined && !Number.isInteger(context.maxOrdersPerDay))
    || (context.marketDataFresh !== undefined && typeof context.marketDataFresh !== 'boolean')
    || !pairValid(context.currentSymbolExposureUsd, context.maxSymbolExposureUsd)
    || !pairValid(context.currentPortfolioExposureUsd, context.maxPortfolioExposureUsd)
    || !pairValid(context.currentAgentExposureUsd, context.maxAgentExposureUsd)
    || !pairValid(context.dailyDrawdownPct, context.maxDailyDrawdownPct)
    || !pairValid(context.ordersInWindow, context.maxOrdersInWindow, true)
    || !pairValid(context.executionErrorsInWindow, context.maxExecutionErrorsInWindow, true)
    || (context.activeBreakers !== undefined
      && (!Array.isArray(context.activeBreakers) || context.activeBreakers.some(value => typeof value !== 'string')));
  if (invalidContext) reasons.push('INVALID_RISK_CONTEXT');
  if (context.marketDataFresh === false) reasons.push('STALE_MARKET_DATA');
  // Persisted breakers stay closed until an operator explicitly resets them.
  if (Array.isArray(context.activeBreakers) && context.activeBreakers.length > 0) reasons.push('PERSISTED_BREAKER_ACTIVE');

  // Exposure limits guard new exposure only; sells reduce exposure.
  const exposureNotional = proposal.side === 'BUY' && Number.isFinite(notional) && notional > 0 ? notional : 0;
  if (exposureNotional > 0) {
    if (context.currentSymbolExposureUsd !== undefined && context.maxSymbolExposureUsd !== undefined
      && context.currentSymbolExposureUsd + exposureNotional > context.maxSymbolExposureUsd + 1e-9) reasons.push('SYMBOL_EXPOSURE_LIMIT');
    if (context.currentPortfolioExposureUsd !== undefined && context.maxPortfolioExposureUsd !== undefined
      && context.currentPortfolioExposureUsd + exposureNotional > context.maxPortfolioExposureUsd + 1e-9) reasons.push('PORTFOLIO_EXPOSURE_LIMIT');
    if (context.currentAgentExposureUsd !== undefined && context.maxAgentExposureUsd !== undefined
      && context.currentAgentExposureUsd + exposureNotional > context.maxAgentExposureUsd + 1e-9) reasons.push('AGENT_EXPOSURE_LIMIT');
  }
  if (context.dailyDrawdownPct !== undefined && context.maxDailyDrawdownPct !== undefined
    && context.dailyDrawdownPct >= context.maxDailyDrawdownPct) reasons.push('DRAWDOWN_LIMIT');
  if (context.ordersInWindow !== undefined && context.maxOrdersInWindow !== undefined
    && context.ordersInWindow >= context.maxOrdersInWindow) reasons.push('ORDER_RATE_LIMIT');
  if (context.executionErrorsInWindow !== undefined && context.maxExecutionErrorsInWindow !== undefined
    && context.executionErrorsInWindow >= context.maxExecutionErrorsInWindow) reasons.push('EXECUTION_ERROR_BREAKER');

  return { approved: reasons.length === 0, reasons, checkedAt: new Date().toISOString() };
}
export function calculateOrderNotional(quantity: number, price: number): number {
  return Math.round(quantity * price * 100) / 100;
}

export function calculateEma(values: number[], period: number): number | null {
  if (period < 1 || values.length < period || values.some(value => !Number.isFinite(value))) return null;
  const multiplier = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (const value of values.slice(period)) ema = (value - ema) * multiplier + ema;
  return ema;
}
export function calculateRsi(values: number[], period = 14): number | null {
  if (period < 2 || values.length < period + 1 || values.some(value => !Number.isFinite(value))) return null;
  const changes = values.slice(-period - 1).slice(1).map((value, index) => value - values.slice(-period - 1)[index]);
  const gains = changes.reduce((sum, change) => sum + Math.max(change, 0), 0) / period;
  const losses = changes.reduce((sum, change) => sum + Math.max(-change, 0), 0) / period;
  if (losses === 0) return gains === 0 ? 50 : 100;
  return 100 - 100 / (1 + gains / losses);
}
export interface StrategyParameters {
  fastEmaPeriod?: number;
  slowEmaPeriod?: number;
  breakoutLookback?: number;
  rsiPeriod?: number;
  rsiOversold?: number;
  rsiOverbought?: number;
  momentumLookback?: number;
  momentumThresholdPct?: number;
  atrPeriod?: number;
  minTrendGapPct?: number;
  maxAtrPct?: number;
}
export const PAPER_STRATEGY_NAMES = [
  'Trend following', 'Momentum', 'Mean reversion', 'Breakout',
  'Volatility filter', 'Paper scalper', 'RSI signals', 'Trend confirmation',
  'Regime trend',
] as const;
type StrategyKey = 'trend'|'momentum'|'mean-reversion'|'breakout'|'volatility'|'scalper'|'rsi'|'regime';
function strategyKey(strategy: string): StrategyKey {
  const normalized = strategy.trim().toLowerCase();
  if (normalized === 'regime trend') return 'regime';
  if (normalized === 'trend following' || normalized === 'trend confirmation' || normalized === 'ema trend') return 'trend';
  if (normalized === 'momentum') return 'momentum';
  if (normalized === 'mean reversion') return 'mean-reversion';
  if (normalized === 'breakout') return 'breakout';
  if (normalized === 'volatility filter') return 'volatility';
  if (normalized === 'paper scalper') return 'scalper';
  if (normalized === 'rsi signals') return 'rsi';
  throw new Error(`Unsupported paper strategy: ${strategy}`);
}
export function validateStrategyParameters(strategy: string, input: StrategyParameters = {}): StrategyParameters {
  const key = strategyKey(strategy);
  const allowed: Record<StrategyKey, (keyof StrategyParameters)[]> = {
    trend: ['fastEmaPeriod','slowEmaPeriod'],
    momentum: ['momentumLookback','momentumThresholdPct'],
    'mean-reversion': ['rsiPeriod','rsiOversold','rsiOverbought'],
    breakout: ['breakoutLookback'],
    volatility: ['momentumLookback','momentumThresholdPct'],
    scalper: ['momentumLookback','momentumThresholdPct'],
    rsi: ['rsiPeriod','rsiOversold','rsiOverbought'],
    regime: ['fastEmaPeriod','slowEmaPeriod','atrPeriod','minTrendGapPct','maxAtrPct'],
  };
  for (const name of Object.keys(input) as (keyof StrategyParameters)[]) {
    if (!allowed[key].includes(name)) throw new Error(`Parameter ${name} is not supported for ${strategy}.`);
    const value = input[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Parameter ${name} must be a finite number.`);
  }
  const defaults: StrategyParameters = key === 'trend' ? {fastEmaPeriod:5,slowEmaPeriod:15}
    : key === 'regime' ? {fastEmaPeriod:8,slowEmaPeriod:21,atrPeriod:14,minTrendGapPct:0.05,maxAtrPct:1.5}
    : key === 'breakout' ? {breakoutLookback:20}
    : key === 'mean-reversion' ? {rsiPeriod:14,rsiOversold:35,rsiOverbought:65}
    : key === 'rsi' ? {rsiPeriod:14,rsiOversold:30,rsiOverbought:70}
    : key === 'scalper' ? {momentumLookback:4,momentumThresholdPct:0.12}
    : key === 'volatility' ? {momentumLookback:8,momentumThresholdPct:0.3}
    : {momentumLookback:12,momentumThresholdPct:0.25};
  const result = {...defaults,...input};
  if (key === 'trend') {
    if (!Number.isInteger(result.fastEmaPeriod) || result.fastEmaPeriod! < 2 || result.fastEmaPeriod! > 50) throw new Error('fastEmaPeriod must be an integer from 2 to 50.');
    if (!Number.isInteger(result.slowEmaPeriod) || result.slowEmaPeriod! < 3 || result.slowEmaPeriod! > 100 || result.slowEmaPeriod! <= result.fastEmaPeriod!) throw new Error('slowEmaPeriod must be an integer from 3 to 100 and greater than fastEmaPeriod.');
  }
  if (key === 'breakout' && (!Number.isInteger(result.breakoutLookback) || result.breakoutLookback! < 5 || result.breakoutLookback! > 100)) throw new Error('breakoutLookback must be an integer from 5 to 100.');
  if (key === 'mean-reversion' || key === 'rsi') {
    if (!Number.isInteger(result.rsiPeriod) || result.rsiPeriod! < 2 || result.rsiPeriod! > 50) throw new Error('rsiPeriod must be an integer from 2 to 50.');
    if (result.rsiOversold! < 10 || result.rsiOversold! > 45 || result.rsiOverbought! < 55 || result.rsiOverbought! > 90 || result.rsiOversold! >= result.rsiOverbought!) throw new Error('RSI thresholds must be oversold 10–45 and overbought 55–90, with oversold below overbought.');
  }
  if (['momentum','volatility','scalper'].includes(key)) {
    if (!Number.isInteger(result.momentumLookback) || result.momentumLookback! < 2 || result.momentumLookback! > 50) throw new Error('momentumLookback must be an integer from 2 to 50.');
    if (result.momentumThresholdPct! < 0.01 || result.momentumThresholdPct! > 5) throw new Error('momentumThresholdPct must be from 0.01 to 5.');
  }
  if (key === 'regime') {
    if (!Number.isInteger(result.fastEmaPeriod) || result.fastEmaPeriod! < 2 || result.fastEmaPeriod! > 50) throw new Error('fastEmaPeriod must be an integer from 2 to 50.');
    if (!Number.isInteger(result.slowEmaPeriod) || result.slowEmaPeriod! < 3 || result.slowEmaPeriod! > 100 || result.slowEmaPeriod! <= result.fastEmaPeriod!) throw new Error('slowEmaPeriod must be an integer from 3 to 100 and greater than fastEmaPeriod.');
    if (!Number.isInteger(result.atrPeriod) || result.atrPeriod! < 2 || result.atrPeriod! > 50) throw new Error('atrPeriod must be an integer from 2 to 50.');
    if (result.minTrendGapPct! < 0 || result.minTrendGapPct! > 2) throw new Error('minTrendGapPct must be from 0 to 2.');
    if (result.maxAtrPct! < 0.05 || result.maxAtrPct! > 10) throw new Error('maxAtrPct must be from 0.05 to 10.');
  }
  return result;
}
export function evaluateStrategy(strategy: string, prices: number[], parameters: StrategyParameters = {}): StrategySignal {
  const key = strategyKey(strategy);
  const config = validateStrategyParameters(strategy,parameters);
  const hold = (reason: string, indicatorValue?: number): StrategySignal => ({ action: 'HOLD', strategy, reason, indicatorValue });
  const lookbackRequired = key === 'breakout' ? config.breakoutLookback! + 1
    : key === 'trend' ? config.slowEmaPeriod!
    : key === 'regime' ? Math.max(config.slowEmaPeriod!, config.atrPeriod! + 1)
    : key === 'mean-reversion' || key === 'rsi' ? config.rsiPeriod! + 1
    : config.momentumLookback! + 1;
  if (prices.length < Math.max(lookbackRequired,21)) return hold(`Waiting for at least ${Math.max(lookbackRequired,21)} market ticks.`);
  if (prices.some(value => !Number.isFinite(value) || value <= 0)) return hold('Market history contains invalid prices.');
  const current = prices[prices.length - 1];
  if (key === 'regime') {
    // Volatility-adaptive trend: EMA slope must be meaningful, and the average
    // true-range proxy must stay inside the configured volatility ceiling.
    const fast = calculateEma(prices, config.fastEmaPeriod!), slow = calculateEma(prices, config.slowEmaPeriod!);
    if (fast === null || slow === null) return hold('EMA history is not ready.');
    const window = prices.slice(-(config.atrPeriod! + 1));
    let rangeSum = 0;
    for (let index = 1; index < window.length; index += 1) rangeSum += Math.abs(window[index] - window[index - 1]);
    const atrPct = (rangeSum / config.atrPeriod! / current) * 100;
    const gapPct = ((fast - slow) / current) * 100;
    if (atrPct > config.maxAtrPct!) {
      return hold(`Volatility ${atrPct.toFixed(2)}% is above the ${config.maxAtrPct}% regime ceiling; staying flat.`, atrPct);
    }
    if (fast > slow && gapPct >= config.minTrendGapPct!) {
      return { action: 'BUY', strategy, reason: `Regime trend: EMA ${config.fastEmaPeriod}/${config.slowEmaPeriod} gap ${gapPct.toFixed(2)}% with ATR ${atrPct.toFixed(2)}% inside the ${config.maxAtrPct}% ceiling.`, indicatorValue: gapPct };
    }
    if (fast < slow && gapPct <= -config.minTrendGapPct!) {
      return { action: 'SELL', strategy, reason: `Regime trend: EMA ${config.fastEmaPeriod}/${config.slowEmaPeriod} gap ${gapPct.toFixed(2)}% with ATR ${atrPct.toFixed(2)}% inside the ${config.maxAtrPct}% ceiling.`, indicatorValue: gapPct };
    }
    return hold(`Regime trend is flat: EMA gap ${gapPct.toFixed(2)}% is below the ${config.minTrendGapPct}% entry floor.`, gapPct);
  }
  if (key === 'trend') {
    const fast = calculateEma(prices, config.fastEmaPeriod!), slow = calculateEma(prices, config.slowEmaPeriod!);
    if (fast === null || slow === null) return hold('EMA history is not ready.');
    return fast > slow ? { action: 'BUY', strategy, reason: `EMA ${config.fastEmaPeriod}/${config.slowEmaPeriod} trend bias is positive.`, indicatorValue: fast - slow }
      : { action: 'SELL', strategy, reason: `EMA ${config.fastEmaPeriod}/${config.slowEmaPeriod} trend bias is negative.`, indicatorValue: fast - slow };
  }
  if (key === 'breakout') {
    const prior = prices.slice(-config.breakoutLookback! - 1, -1);
    const high = Math.max(...prior), low = Math.min(...prior);
    if (current > high) return { action: 'BUY', strategy, reason: `Price broke above the prior ${config.breakoutLookback}-tick range.`, indicatorValue: current - high };
    if (current < low) return { action: 'SELL', strategy, reason: `Price broke below the prior ${config.breakoutLookback}-tick range.`, indicatorValue: current - low };
    return hold('Price remains inside the configured breakout range.');
  }
  if (key === 'mean-reversion' || key === 'rsi') {
    const rsi = calculateRsi(prices, config.rsiPeriod!);
    if (rsi === null) return hold('RSI history is not ready.');
    if (rsi <= config.rsiOversold!) return { action: 'BUY', strategy, reason: `RSI ${rsi.toFixed(1)} reached oversold threshold ${config.rsiOversold}.`, indicatorValue: rsi };
    if (rsi >= config.rsiOverbought!) return { action: 'SELL', strategy, reason: `RSI ${rsi.toFixed(1)} reached overbought threshold ${config.rsiOverbought}.`, indicatorValue: rsi };
    return hold(`RSI ${rsi.toFixed(1)} is inside the configured neutral band.`, rsi);
  }
  const lookback = config.momentumLookback!;
  const base = prices[prices.length - 1 - lookback];
  const changePct = ((current - base) / base) * 100;
  const threshold = config.momentumThresholdPct!;
  if (changePct >= threshold) return { action: 'BUY', strategy, reason: `Positive ${lookback}-tick momentum ${changePct.toFixed(2)}% exceeds configured threshold ${threshold}%.`, indicatorValue: changePct };
  if (changePct <= -threshold) return { action: 'SELL', strategy, reason: `Negative ${lookback}-tick momentum ${changePct.toFixed(2)}% exceeds configured threshold ${threshold}%.`, indicatorValue: changePct };
  return hold(`Momentum ${changePct.toFixed(2)}% has not reached configured threshold ${threshold}%.`, changePct);
}

export * from './backtest';

export * from './walk-forward';

export * from './reconciliation';
export * from './order-book';

import type { OrderProposal, RiskDecision, RiskReason, StrategySignal } from '@vto/contracts';

export const PAPER_SYMBOL_ALLOWLIST = ['BTC/USD', 'ETH/USD', 'SOL/USD'] as const;
export const PAPER_MAX_ORDER_NOTIONAL_USD = 500;
export const PAPER_MAX_ORDERS_PER_DAY = 100;
export const PAPER_STARTING_CASH_USD = 10_000;
export const PAPER_DAILY_LOSS_LIMIT_USD = 500;
export const PAPER_FEE_RATE = 0.001;

export interface RiskContext {
  killSwitchActive: boolean;
  liveTradingEnabled: false;
  ordersToday: number;
  dailyLossUsd: number;
}
export function evaluatePaperOrder(proposal: OrderProposal, context: RiskContext): RiskDecision {
  const reasons: RiskReason[] = [];
  if (context.killSwitchActive) reasons.push('KILL_SWITCH_ACTIVE');
  if (context.liveTradingEnabled !== false) reasons.push('LIVE_MODE_DISABLED');
  if (!(PAPER_SYMBOL_ALLOWLIST as readonly string[]).includes(proposal.symbol)) reasons.push('UNKNOWN_SYMBOL');
  if (!Number.isFinite(proposal.quantity) || proposal.quantity <= 0) reasons.push('INVALID_QUANTITY');
  if (!Number.isFinite(proposal.limitPrice) || proposal.limitPrice <= 0) reasons.push('INVALID_PRICE');
  const notional = proposal.quantity * proposal.limitPrice;
  if (!Number.isFinite(notional) || notional > PAPER_MAX_ORDER_NOTIONAL_USD) reasons.push('ORDER_NOTIONAL_LIMIT');
  if (context.ordersToday >= PAPER_MAX_ORDERS_PER_DAY) reasons.push('DAILY_ORDER_LIMIT');
  if (!Number.isFinite(context.dailyLossUsd) || context.dailyLossUsd >= PAPER_DAILY_LOSS_LIMIT_USD) reasons.push('DAILY_LOSS_LIMIT');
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
export function evaluateStrategy(strategy: string, prices: number[]): StrategySignal {
  const normalized = strategy.toLowerCase();
  const hold = (reason: string, indicatorValue?: number): StrategySignal => ({ action: 'HOLD', strategy, reason, indicatorValue });
  if (prices.length < 21) return hold('Waiting for at least 21 simulated market ticks.');
  const current = prices[prices.length - 1];
  if (normalized.includes('trend') || normalized.includes('confirmation')) {
    const fast = calculateEma(prices, 5), slow = calculateEma(prices, 15);
    if (fast === null || slow === null) return hold('EMA history is not ready.');
    return fast > slow ? { action: 'BUY', strategy, reason: 'Fast EMA is above slow EMA; trend bias is positive.', indicatorValue: fast - slow }
      : { action: 'SELL', strategy, reason: 'Fast EMA is below slow EMA; trend bias is negative.', indicatorValue: fast - slow };
  }
  if (normalized.includes('breakout')) {
    const prior = prices.slice(-21, -1);
    const high = Math.max(...prior), low = Math.min(...prior);
    if (current > high) return { action: 'BUY', strategy, reason: 'Price broke above the recent 20-tick range.', indicatorValue: current - high };
    if (current < low) return { action: 'SELL', strategy, reason: 'Price broke below the recent 20-tick range.', indicatorValue: current - low };
    return hold('Price remains inside the recent range.');
  }
  if (normalized.includes('mean reversion') || normalized.includes('rsi')) {
    const rsi = calculateRsi(prices, 14);
    if (rsi === null) return hold('RSI history is not ready.');
    const lower = normalized.includes('rsi signals') ? 30 : 35;
    const upper = normalized.includes('rsi signals') ? 70 : 65;
    if (rsi <= lower) return { action: 'BUY', strategy, reason: `RSI ${rsi.toFixed(1)} indicates oversold conditions.`, indicatorValue: rsi };
    if (rsi >= upper) return { action: 'SELL', strategy, reason: `RSI ${rsi.toFixed(1)} indicates overbought conditions.`, indicatorValue: rsi };
    return hold(`RSI ${rsi.toFixed(1)} is inside the neutral band.`, rsi);
  }
  const lookback = normalized.includes('scalp') ? 4 : normalized.includes('volatility') ? 8 : 12;
  const changePct = ((current - prices[prices.length - 1 - lookback]) / prices[prices.length - 1 - lookback]) * 100;
  const threshold = normalized.includes('scalp') ? 0.12 : normalized.includes('volatility') ? 0.3 : 0.25;
  if (changePct >= threshold) return { action: 'BUY', strategy, reason: `Positive ${lookback}-tick momentum ${changePct.toFixed(2)}%.`, indicatorValue: changePct };
  if (changePct <= -threshold) return { action: 'SELL', strategy, reason: `Negative ${lookback}-tick momentum ${changePct.toFixed(2)}%.`, indicatorValue: changePct };
  return hold(`Momentum ${changePct.toFixed(2)}% has not reached the signal threshold.`, changePct);
}

export * from './backtest';

export * from './walk-forward';

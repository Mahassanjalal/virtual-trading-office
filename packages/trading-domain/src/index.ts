import type { OrderProposal, RiskDecision, RiskReason } from '@vto/contracts';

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

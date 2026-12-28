import { describe, expect, it } from 'vitest';
import { evaluatePaperOrder, PAPER_MAX_ORDER_NOTIONAL_USD } from './index';

const proposal = { symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000, idempotencyKey: 'test-key' };
const safeContext = { killSwitchActive: false, liveTradingEnabled: false as const, ordersToday: 0, dailyLossUsd: 0 };

describe('paper pre-trade risk gate', () => {
  it('approves an allowed, bounded order', () => {
    expect(evaluatePaperOrder(proposal, safeContext).approved).toBe(true);
  });
  it('blocks an order above the notional cap', () => {
    expect(evaluatePaperOrder({ ...proposal, quantity: 1 }, safeContext).reasons).toContain('ORDER_NOTIONAL_LIMIT');
  });
  it('blocks new orders when kill switch is on', () => {
    expect(evaluatePaperOrder(proposal, { ...safeContext, killSwitchActive: true }).reasons).toContain('KILL_SWITCH_ACTIVE');
  });
  it('blocks unknown symbols', () => {
    expect(evaluatePaperOrder({ ...proposal, symbol: 'UNKNOWN/USD' }, safeContext).reasons).toContain('UNKNOWN_SYMBOL');
  });
  it('blocks invalid quantities and prices', () => {
    expect(evaluatePaperOrder({ ...proposal, quantity: 0, limitPrice: -1 }, safeContext).reasons).toEqual(expect.arrayContaining(['INVALID_QUANTITY', 'INVALID_PRICE']));
  });
  it('stops new orders at the daily loss cap', () => {
    expect(evaluatePaperOrder(proposal, { ...safeContext, dailyLossUsd: 500 }).reasons).toContain('DAILY_LOSS_LIMIT');
  });
  it('enforces the maximum daily order count', () => {
    expect(evaluatePaperOrder(proposal, { ...safeContext, ordersToday: 100 }).reasons).toContain('DAILY_ORDER_LIMIT');
  });
  it('keeps the configured per-order cap finite and positive', () => {
    expect(PAPER_MAX_ORDER_NOTIONAL_USD).toBe(500);
  });
});

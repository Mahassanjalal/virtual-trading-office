import { describe, expect, it } from 'vitest';
import { calculateEma, calculateRsi, evaluatePaperOrder, evaluateStrategy, validateStrategyParameters } from './index';

describe('paper risk gate', () => {
  const proposal = { agentId: 'agent-01', symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000, idempotencyKey: 'test-key' };
  it('approves a valid paper order', () => {
    expect(evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0 }).approved).toBe(true);
  });
  it('rejects a paper order when kill switch is active', () => {
    expect(evaluatePaperOrder(proposal, { killSwitchActive: true, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0 }).reasons).toContain('KILL_SWITCH_ACTIVE');
  });
});
describe('strategy indicators', () => {
  it('calculates an EMA after enough samples', () => {
    expect(calculateEma([1, 2, 3, 4, 5], 3)).toBeCloseTo(4);
    expect(calculateEma([1, 2], 3)).toBeNull();
  });
  it('calculates RSI for an uptrend', () => {
    expect(calculateRsi(Array.from({ length: 16 }, (_, i) => 100 + i), 14)).toBe(100);
  });
  it('waits for enough synthetic ticks before strategy evaluation', () => {
    expect(evaluateStrategy('Trend following', Array.from({ length: 10 }, (_, i) => 100 + i)).action).toBe('HOLD');
  });
  it('returns a trend signal once the moving averages are available', () => {
    const prices = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(evaluateStrategy('Trend following', prices).action).toBe('BUY');
  });
  it('applies custom breakout lookback parameters to the evaluator', () => {
    const prices = [110,...Array.from({length:19},(_,i)=>100+i%5),107];
    expect(evaluateStrategy('Breakout',prices).action).toBe('HOLD');
    expect(evaluateStrategy('Breakout',prices,{breakoutLookback:5}).action).toBe('BUY');
  });
  it('rejects invalid, inconsistent and strategy-inapplicable parameters', () => {
    expect(()=>validateStrategyParameters('Trend following',{fastEmaPeriod:20,slowEmaPeriod:10})).toThrow(/greater than fastEmaPeriod/);
    expect(()=>validateStrategyParameters('RSI signals',{rsiOversold:80})).toThrow(/RSI thresholds/);
    expect(()=>validateStrategyParameters('Momentum',{rsiPeriod:14})).toThrow(/not supported/);
    expect(()=>evaluateStrategy('not a built-in strategy',Array.from({length:30},(_,i)=>100+i))).toThrow(/Unsupported paper strategy/);
  });
});

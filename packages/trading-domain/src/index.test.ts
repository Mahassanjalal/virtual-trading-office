import { describe, expect, it } from 'vitest';
import { breakerForReason, calculateEma, calculateRsi, evaluatePaperOrder, evaluateStrategy, PAPER_BREAKERS, validateStrategyParameters } from './index';

describe('paper risk gate', () => {
  const proposal = { agentId: 'agent-01', symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000, idempotencyKey: 'test-key' };
  it('approves a valid paper order', () => {
    expect(evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0 }).approved).toBe(true);
  });
  it('rejects a paper order when kill switch is active', () => {
    expect(evaluatePaperOrder(proposal, { killSwitchActive: true, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0 }).reasons).toContain('KILL_SWITCH_ACTIVE');
  });
  it('fails closed on stale market data and invalid risk context', () => {
    const stale = evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0, marketDataFresh: false });
    expect(stale.approved).toBe(false);
    expect(stale.reasons).toContain('STALE_MARKET_DATA');
    const invalid = evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0, maxPortfolioExposureUsd: -1 });
    expect(invalid.reasons).toContain('INVALID_RISK_CONTEXT');
  });
  it('enforces symbol, portfolio, agent exposure and drawdown limits at the boundary', () => {
    const decision = evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0,
      currentSymbolExposureUsd: 100, maxSymbolExposureUsd: 149,
      currentPortfolioExposureUsd: 1000, maxPortfolioExposureUsd: 1049,
      currentAgentExposureUsd: 400, maxAgentExposureUsd: 449,
      dailyDrawdownPct: 5, maxDailyDrawdownPct: 5 });
    expect(decision.approved).toBe(false);
    expect(decision.reasons).toEqual(expect.arrayContaining(['SYMBOL_EXPOSURE_LIMIT','PORTFOLIO_EXPOSURE_LIMIT','AGENT_EXPOSURE_LIMIT','DRAWDOWN_LIMIT']));
  });
  it('applies editable policy limits and fails closed on invalid policy values', () => {
    const base = { killSwitchActive: false, liveTradingEnabled: false as const, ordersToday: 0, dailyLossUsd: 0 };
    expect(evaluatePaperOrder(proposal, { ...base, maxOrderNotionalUsd: 40 }).reasons).toContain('ORDER_NOTIONAL_LIMIT');
    expect(evaluatePaperOrder(proposal, { ...base, maxOrderNotionalUsd: 50 }).approved).toBe(true);
    expect(evaluatePaperOrder(proposal, { ...base, maxOrdersPerDay: 1, ordersToday: 1 }).reasons).toContain('DAILY_ORDER_LIMIT');
    expect(evaluatePaperOrder(proposal, { ...base, dailyLossLimitUsd: 10, dailyLossUsd: 10 }).reasons).toContain('DAILY_LOSS_LIMIT');
    expect(evaluatePaperOrder(proposal, { ...base, maxOrderNotionalUsd: 0 }).reasons).toContain('INVALID_RISK_CONTEXT');
    expect(evaluatePaperOrder(proposal, { ...base, dailyLossLimitUsd: Number.NaN }).reasons).toContain('INVALID_RISK_CONTEXT');
  });
  it('enforces rolling order-rate and repeated-execution-error breakers', () => {
    const decision = evaluatePaperOrder(proposal, { killSwitchActive: false, liveTradingEnabled: false, ordersToday: 0, dailyLossUsd: 0,
      ordersInWindow: 10, maxOrdersInWindow: 10, executionErrorsInWindow: 3, maxExecutionErrorsInWindow: 3 });
    expect(decision.reasons).toContain('ORDER_RATE_LIMIT');
    expect(decision.reasons).toContain('EXECUTION_ERROR_BREAKER');
  });
  it('fails closed while a persisted breaker is active and validates breaker input', () => {
    const base = { killSwitchActive: false, liveTradingEnabled: false as const, ordersToday: 0, dailyLossUsd: 0 };
    const blocked = evaluatePaperOrder(proposal, { ...base, activeBreakers: ['DRAWDOWN'] });
    expect(blocked.approved).toBe(false);
    expect(blocked.reasons).toContain('PERSISTED_BREAKER_ACTIVE');
    expect(evaluatePaperOrder(proposal, { ...base, activeBreakers: [] }).approved).toBe(true);
    expect(evaluatePaperOrder(proposal, { ...base, activeBreakers: 'DRAWDOWN' as unknown as string[] }).reasons).toContain('INVALID_RISK_CONTEXT');
  });
  it('maps breaker-triggering reasons and ignores non-breaker reasons', () => {
    expect(PAPER_BREAKERS).toEqual(['DAILY_LOSS', 'DRAWDOWN', 'ORDER_RATE', 'EXECUTION_ERRORS', 'STALE_MARKET_DATA']);
    expect(breakerForReason('DAILY_LOSS_LIMIT')).toBe('DAILY_LOSS');
    expect(breakerForReason('DRAWDOWN_LIMIT')).toBe('DRAWDOWN');
    expect(breakerForReason('ORDER_RATE_LIMIT')).toBe('ORDER_RATE');
    expect(breakerForReason('EXECUTION_ERROR_BREAKER')).toBe('EXECUTION_ERRORS');
    expect(breakerForReason('STALE_MARKET_DATA')).toBe('STALE_MARKET_DATA');
    expect(breakerForReason('PERSISTED_BREAKER_ACTIVE')).toBeNull();
    expect(breakerForReason('KILL_SWITCH_ACTIVE')).toBeNull();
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
  it('trades the regime trend strategy only when trend and volatility agree', () => {
    const steadyTrend = Array.from({ length: 40 }, (_, i) => 100 + i * 0.4);
    const buy = evaluateStrategy('Regime trend', steadyTrend);
    expect(buy.action).toBe('BUY');
    expect(buy.reason).toMatch(/Regime trend/);
    expect(buy.strategy).toBe('Regime trend');

    const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.4);
    expect(evaluateStrategy('Regime trend', falling).action).toBe('SELL');

    const choppy = Array.from({ length: 40 }, (_, i) => 100 + (i % 2 === 0 ? 4 : -4));
    expect(evaluateStrategy('Regime trend', choppy).action).toBe('HOLD');
    expect(evaluateStrategy('Regime trend', choppy).reason).toMatch(/Volatility/);

    const flat = Array.from({ length: 40 }, () => 100);
    expect(evaluateStrategy('Regime trend', flat).action).toBe('HOLD');
    expect(evaluateStrategy('Regime trend', flat).reason).toMatch(/flat/);
  });
  it('validates regime trend parameters', () => {
    expect(validateStrategyParameters('Regime trend', { atrPeriod: 10 })).toMatchObject({ fastEmaPeriod: 8, slowEmaPeriod: 21, atrPeriod: 10, maxAtrPct: 1.5 });
    expect(() => validateStrategyParameters('Regime trend', { atrPeriod: 1 })).toThrow(/atrPeriod/);
    expect(() => validateStrategyParameters('Regime trend', { maxAtrPct: 20 })).toThrow(/maxAtrPct/);
    expect(() => validateStrategyParameters('Regime trend', { minTrendGapPct: -1 })).toThrow(/minTrendGapPct/);
    expect(() => validateStrategyParameters('Regime trend', { rsiPeriod: 14 })).toThrow(/not supported/);
  });
  it('rejects invalid, inconsistent and strategy-inapplicable parameters', () => {
    expect(()=>validateStrategyParameters('Trend following',{fastEmaPeriod:20,slowEmaPeriod:10})).toThrow(/greater than fastEmaPeriod/);
    expect(()=>validateStrategyParameters('RSI signals',{rsiOversold:80})).toThrow(/RSI thresholds/);
    expect(()=>validateStrategyParameters('Momentum',{rsiPeriod:14})).toThrow(/not supported/);
    expect(()=>evaluateStrategy('not a built-in strategy',Array.from({length:30},(_,i)=>100+i))).toThrow(/Unsupported paper strategy/);
  });
});

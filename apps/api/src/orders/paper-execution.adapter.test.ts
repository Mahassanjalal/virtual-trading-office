import { describe, expect, it } from 'vitest';
import { simulatePaperExecution } from './paper-execution.adapter';

describe('simulatePaperExecution', () => {
  it('simulates adverse buy and sell execution with paper fees', () => {
    const buy = simulatePaperExecution({
      symbol: 'BTC/USD', side: 'BUY', quantity: 0.001, limitPrice: 50_000, idempotencyKey: 'buy-1',
    });
    const sell = simulatePaperExecution({
      symbol: 'BTC/USD', side: 'SELL', quantity: 0.001, limitPrice: 50_000, idempotencyKey: 'sell-1',
    });
    expect(buy.mode).toBe('PAPER');
    expect(buy.provider).toBe('INTERNAL_SIMULATOR');
    expect(buy.simulated).toBe(true);
    expect(buy.fillPrice).toBeGreaterThan(50_000);
    expect(sell.fillPrice).toBeLessThan(50_000);
    expect(buy.feeUsd).toBeGreaterThan(0);
  });

  it('fails closed if live execution is requested', () => {
    const previous = process.env.LIVE_TRADING_ENABLED;
    process.env.LIVE_TRADING_ENABLED = 'true';
    try {
      expect(() => simulatePaperExecution({
        symbol: 'BTC/USD', side: 'BUY', quantity: 0.001, limitPrice: 50_000, idempotencyKey: 'live-1',
      })).toThrow(/not implemented or supported/);
    } finally {
      if (previous === undefined) delete process.env.LIVE_TRADING_ENABLED;
      else process.env.LIVE_TRADING_ENABLED = previous;
    }
  });
});

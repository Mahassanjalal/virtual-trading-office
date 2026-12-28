import { describe, expect, it } from 'vitest';
import { runWalkForward } from './walk-forward';
import type { BacktestCandle } from './backtest';

function candles(count: number): BacktestCandle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + Math.sin(index / 5) * 8 + index * 0.08;
    return {
      timestamp: new Date(Date.UTC(2024, 0, 1, 0, index)).toISOString(),
      open: close - 0.2,
      high: close + 0.8,
      low: close - 0.8,
      close,
      volume: 1000,
    };
  });
}

describe('runWalkForward', () => {
  it('produces sequential out-of-sample folds and a buy-and-hold benchmark', () => {
    const result = runWalkForward('EMA trend', candles(240), {
      trainingCandles: 90,
      testingCandles: 30,
    });
    expect(result.foldCount).toBe(5);
    expect(result.folds[0].trainingEnd < result.folds[0].testingStart).toBe(true);
    expect(result.folds[0].testingEnd < result.folds[1].testingStart).toBe(true);
    expect(Number.isFinite(result.outOfSampleReturnPct)).toBe(true);
    expect(Number.isFinite(result.benchmarkReturnPct)).toBe(true);
    expect(result.assumptions.length).toBeGreaterThan(0);
  });

  it('rejects insufficient history and unordered candles', () => {
    expect(() => runWalkForward('EMA trend', candles(100), { trainingCandles: 90, testingCandles: 30 })).toThrow(/requires at least/);
    const invalid = candles(180);
    invalid[40] = { ...invalid[40], timestamp: invalid[39].timestamp };
    expect(() => runWalkForward('EMA trend', invalid, { trainingCandles: 90, testingCandles: 30 })).toThrow(/strictly ordered/);
  });
});

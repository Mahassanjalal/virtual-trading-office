import { runBacktest, type BacktestCandle, type BacktestOptions, type BacktestResult } from './backtest';

export interface WalkForwardOptions extends BacktestOptions {
  trainingCandles?: number;
  testingCandles?: number;
  stepCandles?: number;
}

export interface WalkForwardFold {
  index: number;
  trainingStart: string;
  trainingEnd: string;
  testingStart: string;
  testingEnd: string;
  strategyReturnPct: number;
  benchmarkReturnPct: number;
  excessReturnPct: number;
  maxDrawdownPct: number;
  trades: number;
}

export interface WalkForwardResult {
  strategy: string;
  folds: WalkForwardFold[];
  foldCount: number;
  outOfSampleReturnPct: number;
  benchmarkReturnPct: number;
  excessReturnPct: number;
  averageFoldReturnPct: number;
  positiveFoldsPct: number;
  maxFoldDrawdownPct: number;
  totalOutOfSampleTrades: number;
  assumptions: string[];
}

export function runWalkForward(
  strategy: string,
  candles: BacktestCandle[],
  options: WalkForwardOptions = {},
): WalkForwardResult {
  const training = Math.max(30, Math.trunc(options.trainingCandles ?? 120));
  const testing = Math.max(10, Math.trunc(options.testingCandles ?? 30));
  const step = Math.max(testing, Math.trunc(options.stepCandles ?? testing));
  if (candles.length < training + testing + 21) {
    throw new Error(`Walk-forward evaluation requires at least ${training + testing + 21} candles.`);
  }
  for (let i = 1; i < candles.length; i++) {
    if (Date.parse(candles[i].timestamp) <= Date.parse(candles[i - 1].timestamp)) {
      throw new Error('Walk-forward candles must be strictly ordered.');
    }
  }

  const folds: WalkForwardFold[] = [];
  let testStart = training;
  let compoundedStrategy = 1;
  let compoundedBenchmark = 1;
  let index = 0;
  while (testStart + testing <= candles.length) {
    const testEnd = testStart + testing;
    const contextStart = Math.max(0, testStart - training);
    const segment = candles.slice(contextStart, testEnd);
    const warmupCandles = testStart - contextStart + 21;
    const result: BacktestResult = runBacktest(strategy, segment, {
      ...options,
      warmupCandles,
    });
    const testCandles = candles.slice(testStart, testEnd);
    const benchmarkReturn = testCandles[testCandles.length - 1].close / testCandles[0].open - 1;
    const strategyReturn = result.totalReturnPct / 100;
    compoundedStrategy *= 1 + strategyReturn;
    compoundedBenchmark *= 1 + benchmarkReturn;
    folds.push({
      index: ++index,
      trainingStart: candles[contextStart].timestamp,
      trainingEnd: candles[testStart - 1].timestamp,
      testingStart: testCandles[0].timestamp,
      testingEnd: testCandles[testCandles.length - 1].timestamp,
      strategyReturnPct: round(strategyReturn * 100),
      benchmarkReturnPct: round(benchmarkReturn * 100),
      excessReturnPct: round((strategyReturn - benchmarkReturn) * 100),
      maxDrawdownPct: result.maxDrawdownPct,
      trades: result.trades.filter(trade => Date.parse(trade.timestamp) >= Date.parse(testCandles[0].timestamp)).length,
    });
    testStart += step;
  }

  const average = folds.reduce((sum, fold) => sum + fold.strategyReturnPct, 0) / folds.length;
  const benchmarkReturnPct = round((compoundedBenchmark - 1) * 100);
  const outOfSampleReturnPct = round((compoundedStrategy - 1) * 100);
  return {
    strategy,
    folds,
    foldCount: folds.length,
    outOfSampleReturnPct,
    benchmarkReturnPct,
    excessReturnPct: round(outOfSampleReturnPct - benchmarkReturnPct),
    averageFoldReturnPct: round(average),
    positiveFoldsPct: round(folds.filter(fold => fold.strategyReturnPct > 0).length / folds.length * 100),
    maxFoldDrawdownPct: round(Math.max(...folds.map(fold => fold.maxDrawdownPct))),
    totalOutOfSampleTrades: folds.reduce((sum, fold) => sum + fold.trades, 0),
    assumptions: [
      'Each fold uses only candles preceding its test window for strategy warm-up; test-window results are out-of-sample.',
      'The benchmark is buy-and-hold from the first test candle open to the last test candle close in each fold.',
      'Fold returns are compounded sequentially; overlapping test windows are avoided by the default step equal to test length.',
      'Fees and slippage use the same settings as the underlying paper backtest. Results are simulations, not forecasts.',
    ],
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

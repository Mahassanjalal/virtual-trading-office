import type { StrategySignal } from '@vto/contracts';
import { evaluateStrategy, validateStrategyParameters, type StrategyParameters } from './index';

export interface BacktestCandle { timestamp: string; open: number; high: number; low: number; close: number; volume?: number; }
export interface BacktestOptions { startingCashUsd?: number; feeRate?: number; slippageBps?: number; positionFraction?: number; warmupCandles?: number; strategyParameters?: StrategyParameters; }
export interface BacktestTrade { side: 'BUY' | 'SELL'; timestamp: string; price: number; quantity: number; feeUsd: number; pnlUsd: number; }
export interface BacktestResult {
  strategy: string; candles: number; trades: BacktestTrade[]; startingCashUsd: number; endingEquityUsd: number;
  totalReturnPct: number; maxDrawdownPct: number; winRatePct: number; profitFactor: number | null;
  feesUsd: number; exposurePct: number; assumptions: string[];
}
const finitePositive = (value: number): boolean => Number.isFinite(value) && value > 0;
function validateCandles(candles: BacktestCandle[]): void {
  if (candles.length < 30) throw new Error('Backtest requires at least 30 candles.');
  let previous = -Infinity;
  for (const candle of candles) {
    const time = Date.parse(candle.timestamp);
    if (!Number.isFinite(time) || time <= previous) throw new Error('Candle timestamps must be valid and strictly increasing.');
    previous = time;
    if (![candle.open,candle.high,candle.low,candle.close].every(finitePositive) || candle.high < Math.max(candle.open,candle.close) || candle.low > Math.min(candle.open,candle.close) || candle.high < candle.low)
      throw new Error('Candle OHLC values are invalid.');
  }
}
export function runBacktest(strategy: string, candles: BacktestCandle[], options: BacktestOptions = {}): BacktestResult {
  validateCandles(candles);
  const strategyParameters=validateStrategyParameters(strategy,options.strategyParameters);
  const startingCash = options.startingCashUsd ?? 10_000;
  const feeRate = options.feeRate ?? 0.001;
  const slippage = (options.slippageBps ?? 5) / 10_000;
  const positionFraction = options.positionFraction ?? 0.25;
  const warmup = options.warmupCandles ?? 21;
  if (!finitePositive(startingCash) || feeRate < 0 || feeRate > 0.05 || slippage < 0 || slippage > 0.05 || positionFraction <= 0 || positionFraction > 1 || warmup < 21 || warmup >= candles.length)
    throw new Error('Backtest options are outside supported bounds.');
  let cash = startingCash, quantity = 0, entryPrice = 0, fees = 0, exposureBars = 0, peak = startingCash, maxDrawdown = 0;
  const trades: BacktestTrade[] = [], equityCurve: number[] = [];
  const closes: number[] = [];
  for (let i=0;i<candles.length;i++) {
    const candle = candles[i]; closes.push(candle.close);
    const mark = candle.close;
    const equity = cash + quantity * mark;
    peak = Math.max(peak,equity); maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak-equity)/peak : 0);
    equityCurve.push(equity);
    if (quantity > 0) exposureBars++;
    if (i < warmup || i === candles.length-1) continue;
    const signal: StrategySignal = evaluateStrategy(strategy, closes.slice(0,i+1), strategyParameters);
    if (signal.action === 'BUY' && quantity === 0) {
      const fill = candles[i+1].open * (1+slippage);
      const budget = cash * positionFraction;
      const qty = Math.floor((budget/(1+feeRate)/fill)*1e8)/1e8;
      if (qty <= 0) continue;
      const notional = qty*fill, fee = notional*feeRate;
      cash -= notional+fee; quantity=qty; entryPrice=fill; fees+=fee;
      trades.push({side:'BUY',timestamp:candles[i+1].timestamp,price:fill,quantity:qty,feeUsd:fee,pnlUsd:0});
    } else if (signal.action === 'SELL' && quantity > 0) {
      const fill = candles[i+1].open * (1-slippage);
      const notional=quantity*fill, fee=notional*feeRate, pnl=(fill-entryPrice)*quantity-fee;
      cash += notional-fee; fees+=fee;
      trades.push({side:'SELL',timestamp:candles[i+1].timestamp,price:fill,quantity,feeUsd:fee,pnlUsd:pnl});
      quantity=0; entryPrice=0;
    }
  }
  const lastClose=candles[candles.length-1].close;
  const endingEquity=cash+quantity*lastClose;
  const completed=trades.filter(t=>t.side==='SELL'), wins=completed.filter(t=>t.pnlUsd>0), grossProfit=completed.reduce((s,t)=>s+Math.max(0,t.pnlUsd),0), grossLoss=completed.reduce((s,t)=>s+Math.max(0,-t.pnlUsd),0);
  return {strategy,candles:candles.length,trades,startingCashUsd:startingCash,endingEquityUsd:Math.round(endingEquity*100)/100,
    totalReturnPct:Math.round((endingEquity/startingCash-1)*10000)/100,
    maxDrawdownPct:Math.round(maxDrawdown*10000)/100,
    winRatePct:completed.length?Math.round(wins.length/completed.length*10000)/100:0,
    profitFactor:grossLoss===0?(grossProfit>0?null:0):Math.round(grossProfit/grossLoss*100)/100,
    feesUsd:Math.round(fees*100)/100,exposurePct:Math.round(exposureBars/candles.length*10000)/100,
    assumptions:['Signals use candle closes; orders fill at the next candle open (no look-ahead).','Fees and fixed slippage are applied to each fill.','Long-only, one position at a time; no leverage, funding, borrow costs or partial fills.','Open positions are marked to the final close; this is a simulation, not a forecast.']};
}

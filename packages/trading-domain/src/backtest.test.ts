import { describe, expect, it } from 'vitest';
import { runBacktest, type BacktestCandle } from './backtest';

function candles(): BacktestCandle[] {
  return Array.from({length:80},(_,i)=>{const close=100+i*0.5+Math.sin(i/3)*2;return {timestamp:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),open:close-0.2,high:close+1,low:close-1,close,volume:1000};});
}
describe('historical backtest engine',()=>{
  it('uses the configured strategy parameters during historical replay', () => {
    const candles=Array.from({length:40},(_,i)=>{
      const close=i===10?120:i===25?107:100+(i%4);
      const open=close-0.1;
      return {timestamp:new Date(Date.UTC(2025,0,1+i)).toISOString(),open,high:close+0.5,low:open-0.5,close,volume:1000};
    });
    const defaults=runBacktest('Breakout',candles);
    const shortLookback=runBacktest('Breakout',candles,{strategyParameters:{breakoutLookback:5}});
    expect(shortLookback.trades.length).toBeGreaterThan(defaults.trades.length);
  });

  it('uses next-candle opens and includes trading costs in result',()=>{
    const result=runBacktest('Trend following',candles(),{feeRate:0.001,slippageBps:5});
    expect(result.candles).toBe(80); expect(result.startingCashUsd).toBe(10000);
    expect(result.trades.length).toBeGreaterThan(0); expect(result.feesUsd).toBeGreaterThan(0);
    expect(result.assumptions.some(x=>x.includes('next candle open'))).toBe(true);
  });
  it('rejects unordered or invalid OHLC candles',()=>{
    const rows=candles(); rows[4]={...rows[4],timestamp:rows[2].timestamp};
    expect(()=>runBacktest('Trend following',rows)).toThrow(/strictly increasing/);
  });
  it('rejects unrealistic option values',()=>expect(()=>runBacktest('Trend following',candles(),{slippageBps:1000})).toThrow(/bounds/));
});

import { useState } from 'react';
import { BarChart3, Play } from 'lucide-react';
import { vtoApi, type BacktestResult } from './api';

const EXAMPLE = JSON.stringify(Array.from({ length: 40 }, (_, i) => {
  const close = 100 + i * 0.8 + Math.sin(i / 2) * 3;
  return { timestamp: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(), open: close - 0.4, high: close + 1, low: close - 1, close, volume: 1000 + i * 10 };
}), null, 2);

export default function BacktestPanel() {
  const [strategy, setStrategy] = useState('Trend following');
  const [raw, setRaw] = useState(EXAMPLE);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true); setError(''); setResult(null);
    try {
      const candles = JSON.parse(raw);
      if (!Array.isArray(candles)) throw new Error('Candle input must be a JSON array.');
      setResult(await vtoApi.runBacktest({ strategy, candles, options: { startingCashUsd: 10000, feeRate: 0.001, slippageBps: 5, positionFraction: 0.25 } }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Backtest request failed.'); }
    finally { setBusy(false); }
  }
  return <section className="backtest-panel">
    <div className="backtest-heading"><div><strong><BarChart3 size={16}/> Historical backtest</strong><span>Paste OHLC candle JSON or edit the sample. No live data is fetched.</span></div><button onClick={() => void run()} disabled={busy}><Play size={14}/>{busy ? 'Running…' : 'Run backtest'}</button></div>
    <div className="backtest-inputs"><label>Strategy<select value={strategy} onChange={e => setStrategy(e.target.value)}><option>Trend following</option><option>Momentum</option><option>Mean reversion</option><option>Breakout</option><option>Volatility filter</option><option>Paper scalper</option><option>RSI signals</option></select></label><label>OHLC candles (JSON array)<textarea spellCheck={false} value={raw} onChange={e => setRaw(e.target.value)} /></label></div>
    {error && <p className="backtest-error">{error}</p>}
    {result && <><div className="backtest-metrics"><div><span>Ending equity</span><strong>${result.endingEquityUsd.toFixed(2)}</strong></div><div><span>Return</span><strong className={result.totalReturnPct >= 0 ? 'positive' : 'negative'}>{result.totalReturnPct.toFixed(2)}%</strong></div><div><span>Max drawdown</span><strong>{result.maxDrawdownPct.toFixed(2)}%</strong></div><div><span>Win rate</span><strong>{result.winRatePct.toFixed(2)}%</strong></div><div><span>Profit factor</span><strong>{result.profitFactor === null ? '∞*' : result.profitFactor.toFixed(2)}</strong></div><div><span>Trades / fees</span><strong>{result.trades.length} / ${result.feesUsd.toFixed(2)}</strong></div></div><p className="backtest-disclaimer">Simulation only. {result.candles} candles · {result.exposurePct.toFixed(1)}% exposure. *No losing trades recorded; this is not proof of strategy quality.</p></>}
  </section>;
}

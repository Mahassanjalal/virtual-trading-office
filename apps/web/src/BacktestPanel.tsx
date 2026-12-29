import { useState } from 'react';
import { BarChart3, Play } from 'lucide-react';
import { vtoApi, type BacktestResult } from './api';

const DEFAULT_PARAMS:Record<string,Record<string,number>>={
 'Regime trend':{fastEmaPeriod:8,slowEmaPeriod:21,atrPeriod:14,minTrendGapPct:0.05,maxAtrPct:1.5},
 'Trend following':{fastEmaPeriod:5,slowEmaPeriod:15},
 'Trend confirmation':{fastEmaPeriod:5,slowEmaPeriod:15},
 Momentum:{momentumLookback:12,momentumThresholdPct:0.25},
 'Mean reversion':{rsiPeriod:14,rsiOversold:35,rsiOverbought:65},
 'RSI signals':{rsiPeriod:14,rsiOversold:30,rsiOverbought:70},
 Breakout:{breakoutLookback:20},
 'Volatility filter':{momentumLookback:8,momentumThresholdPct:0.3},
 'Paper scalper':{momentumLookback:4,momentumThresholdPct:0.12},
};
const EXAMPLE = JSON.stringify(Array.from({ length: 40 }, (_, i) => {
  const close = 100 + i * 0.8 + Math.sin(i / 2) * 3;
  return { timestamp: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(), open: close - 0.4, high: close + 1, low: close - 1, close, volume: 1000 + i * 10 };
}), null, 2);

export default function BacktestPanel({ online = true, role = '' }: { online?: boolean; role?: string }) {
  const canRun = online && ['OWNER', 'ADMIN', 'RESEARCHER'].includes(role);
  const [strategy, setStrategy] = useState('Trend following');
  const [parameters,setParameters]=useState(JSON.stringify(DEFAULT_PARAMS['Trend following'],null,2));
  const [raw, setRaw] = useState(EXAMPLE);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    if (!canRun) { setError(online ? 'Your role is not permitted to run backtests.' : 'The account API is unavailable.'); return; }
    setBusy(true); setError(''); setResult(null);
    try {
      const candles = JSON.parse(raw);
      if (!Array.isArray(candles)) throw new Error('Candle input must be a JSON array.');
      const strategyParameters:unknown=JSON.parse(parameters);
      if(!strategyParameters||typeof strategyParameters!=='object'||Array.isArray(strategyParameters)||Object.values(strategyParameters as Record<string,unknown>).some(value=>typeof value!=='number'||!Number.isFinite(value)))throw new Error('Strategy parameters must be a JSON object containing finite numbers.');
      setResult(await vtoApi.runBacktest({ strategy, candles, options: { startingCashUsd: 10000, feeRate: 0.001, slippageBps: 5, positionFraction: 0.25, strategyParameters:strategyParameters as Record<string,number> } }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Backtest request failed.'); }
    finally { setBusy(false); }
  }
  return <section className="backtest-panel">
    <div className="backtest-heading"><div><strong><BarChart3 size={16}/> Historical backtest</strong><span>Paste OHLC candle JSON or edit the sample. No live data is fetched.{!online ? ' API offline.' : ''}</span></div><button onClick={() => void run()} disabled={busy || !canRun}><Play size={14}/>{busy ? 'Running…' : 'Run backtest'}</button></div>
    <div className="backtest-inputs"><label>Strategy<select value={strategy} onChange={e => {setStrategy(e.target.value);setParameters(JSON.stringify(DEFAULT_PARAMS[e.target.value],null,2));}}>{Object.keys(DEFAULT_PARAMS).map(name=><option key={name}>{name}</option>)}</select></label><label>Strategy parameters (JSON)<textarea spellCheck={false} rows={4} value={parameters} onChange={e=>setParameters(e.target.value)}/></label><label>OHLC candles (JSON array)<textarea spellCheck={false} value={raw} onChange={e => setRaw(e.target.value)} /></label></div>
    {error && <p className="backtest-error">{error}</p>}
    {result && <><div className="backtest-metrics"><div><span>Ending equity</span><strong>${result.endingEquityUsd.toFixed(2)}</strong></div><div><span>Return</span><strong className={result.totalReturnPct >= 0 ? 'positive' : 'negative'}>{result.totalReturnPct.toFixed(2)}%</strong></div><div><span>Max drawdown</span><strong>{result.maxDrawdownPct.toFixed(2)}%</strong></div><div><span>Win rate</span><strong>{result.winRatePct.toFixed(2)}%</strong></div><div><span>Profit factor</span><strong>{result.profitFactor === null ? '∞*' : result.profitFactor.toFixed(2)}</strong></div><div><span>Trades / fees</span><strong>{result.trades.length} / ${result.feesUsd.toFixed(2)}</strong></div></div><p className="backtest-disclaimer">Simulation only. {result.candles} candles · {result.exposurePct.toFixed(1)}% exposure. *No losing trades recorded; this is not proof of strategy quality.</p></>}
  </section>;
}

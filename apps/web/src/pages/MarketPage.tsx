import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import MarketChart from '../MarketChart';

export default function MarketPage() {
  const { data } = useAccount();
  const market = data.market;
  return <>
    <PageHeader eyebrow="Public data" title="Market" subtitle="Exchange OHLC candles and the live paper feed. Market data comes from the configured public provider; orders stay simulated." />
    <MarketChart />
    <section className="card" style={{ marginTop: 16 }}>
      <div className="card-head">
        <div><strong>Live feed quotes</strong><span>{market?.source ?? 'CONNECTING'} · {market?.status ?? 'CONNECTING'} · interval {market?.tickIntervalMs ?? 0} ms</span></div>
        <small>{market?.lastUpdatedAt ? new Date(market.lastUpdatedAt).toLocaleTimeString() : 'waiting'}</small>
      </div>
      {(market?.quotes.length ?? 0) === 0
        ? <p className="empty-state">Waiting for the market feed. Quotes appear when the public provider is reachable.</p>
        : <div className="quote-grid">{market?.quotes.map(quote => <article key={quote.symbol} className="quote-card">
          <span>{quote.symbol}</span>
          <strong>${quote.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          <em className={quote.change24hPct >= 0 ? 'positive' : 'negative'}>{quote.change24hPct >= 0 ? '+' : ''}{quote.change24hPct.toFixed(2)}% · 24h</em>
          <small>{quote.tickCount} ticks · {quote.source} · {new Date(quote.updatedAt).toLocaleTimeString()}</small>
        </article>)}</div>}
      {market?.lastError && <p className="inline-error">{market.lastError}</p>}
    </section>
  </>;
}

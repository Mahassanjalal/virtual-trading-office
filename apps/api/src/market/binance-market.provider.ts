import { Injectable } from '@nestjs/common';
import type { MarketDataProvider, ProviderQuote } from './market-provider';
const SYMBOLS: Record<string, string> = { 'BTC/USD': 'BTCUSDT', 'ETH/USD': 'ETHUSDT', 'SOL/USD': 'SOLUSDT' };
@Injectable()
export class BinanceMarketDataProvider implements MarketDataProvider {
  readonly source = 'BINANCE' as const;
  private readonly baseUrl = process.env.BINANCE_REST_URL ?? 'https://api.binance.com';
  async fetchQuotes(): Promise<ProviderQuote[]> {
    const url = new URL('/api/v3/ticker/24hr', this.baseUrl);
    url.searchParams.set('symbols', JSON.stringify(Object.values(SYMBOLS)));
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Binance market-data request failed: HTTP ${response.status}`);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error('Binance returned an invalid ticker response.');
    const rows = new Map<string, Record<string, unknown>>();
    for (const item of payload) if (item && typeof item === 'object' && 'symbol' in item) rows.set(String(item.symbol), item as Record<string, unknown>);
    const timestamp = new Date().toISOString();
    return Object.entries(SYMBOLS).map(([symbol, providerSymbol]) => {
      const row = rows.get(providerSymbol);
      const price = Number(row?.lastPrice);
      const change24hPct = Number(row?.priceChangePercent);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(change24hPct)) throw new Error(`Binance returned invalid quote data for ${providerSymbol}.`);
      return { symbol, price, change24hPct, timestamp };
    });
  }
}

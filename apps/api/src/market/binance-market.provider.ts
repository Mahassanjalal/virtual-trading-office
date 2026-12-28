import { Injectable } from '@nestjs/common';
import type { MarketDataProvider, ProviderQuote } from './market-provider';

export interface ProviderCandle {
  symbol: string;
  timeframe: string;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const SYMBOLS: Record<string, string> = { 'BTC/USD': 'BTCUSDT', 'ETH/USD': 'ETHUSDT', 'SOL/USD': 'SOLUSDT' };
const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

export class BinanceProviderError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); this.name = 'BinanceProviderError'; }
}

@Injectable()
export class BinanceMarketDataProvider implements MarketDataProvider {
  readonly source = 'BINANCE' as const;
  private readonly baseUrl = process.env.BINANCE_REST_URL ?? 'https://api.binance.com';
  private readonly fallbackUrl = process.env.BINANCE_FALLBACK_REST_URL ?? 'https://data-api.binance.vision';

  private async requestJson(url: URL): Promise<unknown> {
    const bases = [this.baseUrl, this.fallbackUrl].filter((value, index, all) => all.indexOf(value) === index);
    let lastError: unknown;
    for (const base of bases) {
      const target = new URL(url.pathname + url.search, base);
      try {
        const response = await fetch(target, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } });
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          const error = new BinanceProviderError(`Binance market-data request failed: HTTP ${response.status}`, retryable);
          lastError = error;
          if (retryable) continue;
          throw error;
        }
        return await response.json();
      } catch (error) {
        lastError = error;
        if (error instanceof BinanceProviderError && !error.retryable) throw error;
      }
    }
    throw lastError instanceof Error ? lastError : new BinanceProviderError('All configured public market-data endpoints failed.', true);
  }

  async fetchQuotes(): Promise<ProviderQuote[]> {
    const url = new URL('/api/v3/ticker/24hr', this.baseUrl);
    url.searchParams.set('symbols', JSON.stringify(Object.values(SYMBOLS)));
    const payload = await this.requestJson(url);
    if (!Array.isArray(payload)) throw new BinanceProviderError('Binance returned an invalid ticker response.', false);
    const rows = new Map<string, Record<string, unknown>>();
    for (const item of payload) if (item && typeof item === 'object' && 'symbol' in item) rows.set(String(item.symbol), item as Record<string, unknown>);
    const timestamp = new Date().toISOString();
    return Object.entries(SYMBOLS).map(([symbol, providerSymbol]) => {
      const row = rows.get(providerSymbol);
      const price = Number(row?.lastPrice);
      const change24hPct = Number(row?.priceChangePercent);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(change24hPct)) throw new BinanceProviderError(`Binance returned invalid quote data for ${providerSymbol}.`, false);
      return { symbol, price, change24hPct, timestamp };
    });
  }

  async fetchCandles(symbol: string, timeframe: string, limit = 500, startTime?: number): Promise<ProviderCandle[]> {
    const providerSymbol = SYMBOLS[symbol];
    if (!providerSymbol) throw new Error(`Unsupported market symbol: ${symbol}`);
    if (!(INTERVALS as readonly string[]).includes(timeframe)) throw new Error(`Unsupported candle timeframe: ${timeframe}`);
    const safeLimit = Math.max(1, Math.min(1000, Math.trunc(limit) || 500));
    const url = new URL('/api/v3/klines', this.baseUrl);
    url.searchParams.set('symbol', providerSymbol);
    url.searchParams.set('interval', timeframe);
    url.searchParams.set('limit', String(safeLimit));
    if (startTime !== undefined) url.searchParams.set('startTime', String(Math.max(0, Math.trunc(startTime))));
    const payload = await this.requestJson(url);
    if (!Array.isArray(payload)) throw new BinanceProviderError('Binance returned an invalid kline response.', false);
    return payload.map((row, index) => {
      if (!Array.isArray(row) || row.length < 6) throw new BinanceProviderError(`Binance returned a malformed candle at index ${index}.`, false);
      const [openTime, open, high, low, close, volume] = row;
      const candle = { symbol, timeframe, timestamp: new Date(Number(openTime)).toISOString(), open: Number(open), high: Number(high), low: Number(low), close: Number(close), volume: Number(volume) };
      if (!Number.isFinite(Date.parse(candle.timestamp)) || ![candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite) ||
          candle.open <= 0 || candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close) || candle.low <= 0 || candle.volume < 0) {
        throw new BinanceProviderError(`Binance returned invalid OHLC values at index ${index}.`, false);
      }
      return candle;
    });
  }
}

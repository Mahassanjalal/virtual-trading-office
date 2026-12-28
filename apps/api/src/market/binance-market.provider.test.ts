import { afterEach, describe, expect, it, vi } from 'vitest';
import { BinanceMarketDataProvider } from './binance-market.provider';

describe('BinanceMarketDataProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes supported public ticker quotes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [
      { symbol: 'BTCUSDT', lastPrice: '67000.12', priceChangePercent: '1.25' },
      { symbol: 'ETHUSDT', lastPrice: '3400.50', priceChangePercent: '-0.50' },
      { symbol: 'SOLUSDT', lastPrice: '180.25', priceChangePercent: '2.00' },
    ] });
    vi.stubGlobal('fetch', fetchMock);
    const quotes = await new BinanceMarketDataProvider().fetchQuotes();
    expect(quotes).toHaveLength(3);
    expect(quotes[0]).toMatchObject({ symbol: 'BTC/USD', price: 67000.12, change24hPct: 1.25 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects non-success provider responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(new BinanceMarketDataProvider().fetchQuotes()).rejects.toThrow('HTTP 429');
  });

  it('rejects incomplete or invalid quote sets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ symbol: 'BTCUSDT', lastPrice: '0', priceChangePercent: '1' }] }));
    await expect(new BinanceMarketDataProvider().fetchQuotes()).rejects.toThrow('invalid quote data');
  });

  it('normalizes exchange OHLC klines into candles', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [[
      1735689600000, '100', '112', '95', '108', '42.5', 1735689659999, '0', 12, '0', '0', '0'
    ]] }));
    const candles = await new BinanceMarketDataProvider().fetchCandles('BTC/USD', '1m', 50);
    expect(candles).toHaveLength(1);
    expect(candles[0]).toMatchObject({ symbol: 'BTC/USD', timeframe: '1m', open: 100, high: 112, low: 95, close: 108, volume: 42.5 });
    expect(candles[0].timestamp).toBe(new Date(1735689600000).toISOString());
  });

  it('caps provider candle requests and rejects malformed OHLC payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [[1, '10', '9', '8', '11', '1']] });
    vi.stubGlobal('fetch', fetchMock);
    await expect(new BinanceMarketDataProvider().fetchCandles('BTC/USD', '1m', 5000)).rejects.toThrow('invalid OHLC');
    expect(String(fetchMock.mock.calls[0][0])).toContain('limit=1000');
  });

  it('rejects unsupported symbols and timeframes before network access', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(new BinanceMarketDataProvider().fetchCandles('DOGE/USD', '1m')).rejects.toThrow('Unsupported market symbol');
    await expect(new BinanceMarketDataProvider().fetchCandles('BTC/USD', '2m')).rejects.toThrow('Unsupported candle timeframe');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

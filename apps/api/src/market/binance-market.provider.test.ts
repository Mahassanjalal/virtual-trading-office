import { afterEach, describe, expect, it, vi } from 'vitest';
import { BinanceMarketDataProvider } from './binance-market.provider';

describe('BinanceMarketDataProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes supported public ticker quotes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { symbol: 'BTCUSDT', lastPrice: '67000.12', priceChangePercent: '1.25' },
        { symbol: 'ETHUSDT', lastPrice: '3400.50', priceChangePercent: '-0.50' },
        { symbol: 'SOLUSDT', lastPrice: '180.25', priceChangePercent: '2.00' },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);
    const provider = new BinanceMarketDataProvider();
    const quotes = await provider.fetchQuotes();
    expect(quotes).toHaveLength(3);
    expect(quotes[0]).toMatchObject({ symbol: 'BTC/USD', price: 67000.12, change24hPct: 1.25 });
    expect(quotes[1]).toMatchObject({ symbol: 'ETH/USD', price: 3400.5, change24hPct: -0.5 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects non-success provider responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(new BinanceMarketDataProvider().fetchQuotes()).rejects.toThrow('HTTP 429');
  });

  it('rejects incomplete or invalid quote sets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ symbol: 'BTCUSDT', lastPrice: '0', priceChangePercent: '1' }],
    }));
    await expect(new BinanceMarketDataProvider().fetchQuotes()).rejects.toThrow('invalid quote data');
  });
});

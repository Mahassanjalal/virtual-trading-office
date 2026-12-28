export type MarketDataSource = 'BINANCE' | 'SIMULATED';
export interface ProviderQuote { symbol: string; price: number; change24hPct: number; timestamp: string; }
export interface MarketDataProvider { readonly source: MarketDataSource; fetchQuotes(): Promise<ProviderQuote[]>; }

import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import type { BacktestCandle } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import { BinanceMarketDataProvider } from './binance-market.provider';
import type { ImportCandlesDto } from './historical-candles.dto';

export interface StoredCandleBatch {
  symbol: string;
  timeframe: string;
  candles: BacktestCandle[];
  updatedAt: string;
}

@Injectable()
export class HistoricalCandlesService implements OnModuleInit {
  private readonly batches = new Map<string, StoredCandleBatch>();
  constructor(private readonly persistence: PersistenceService, private readonly binance: BinanceMarketDataProvider) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.persistence.load<StoredCandleBatch[]>('market.historical-candles');
    saved?.forEach(batch => this.batches.set(this.key(batch.symbol, batch.timeframe), batch));
  }

  private key(symbol: string, timeframe: string): string { return `${symbol}::${timeframe}`; }

  private async store(symbol: string, timeframe: string, incoming: BacktestCandle[]): Promise<StoredCandleBatch> {
    const key = this.key(symbol, timeframe);
    const prior = this.batches.get(key)?.candles ?? [];
    const merged = new Map<string, BacktestCandle>(prior.map(candle => [candle.timestamp, candle]));
    incoming.forEach(candle => merged.set(candle.timestamp, candle));
    const candles = [...merged.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-20000);
    const batch: StoredCandleBatch = { symbol, timeframe, candles, updatedAt: new Date().toISOString() };
    const next = [...this.batches.entries()].filter(([entryKey]) => entryKey !== key).map(([, value]) => value).concat(batch);
    await this.persistence.save('market.historical-candles', next);
    this.batches.set(key, batch);
    return batch;
  }

  async import(input: ImportCandlesDto): Promise<StoredCandleBatch> {
    const incoming = input.candles as BacktestCandle[];
    for (let i = 0; i < incoming.length; i++) {
      const candle = incoming[i];
      const time = Date.parse(candle.timestamp);
      if (!Number.isFinite(time) || candle.low > Math.min(candle.open, candle.close) ||
          candle.high < Math.max(candle.open, candle.close) || candle.high < candle.low) {
        throw new BadRequestException(`Invalid OHLC candle at index ${i}.`);
      }
      if (i > 0 && Date.parse(incoming[i - 1].timestamp) >= time) {
        throw new BadRequestException('Candles must be strictly ordered by timestamp with no duplicates.');
      }
    }
    return this.store(input.symbol, input.timeframe, incoming);
  }

  async ingestFromProvider(symbol: string, timeframe: string, limit = 500): Promise<StoredCandleBatch> {
    const incoming = await this.binance.fetchCandles(symbol, timeframe, limit);
    return this.store(symbol, timeframe, incoming);
  }

  get(symbol: string, timeframe: string, limit = 20000): StoredCandleBatch | null {
    const batch = this.batches.get(this.key(symbol, timeframe));
    if (!batch) return null;
    return { ...batch, candles: batch.candles.slice(-Math.max(1, Math.min(20000, Math.trunc(limit) || 20000))) };
  }
}

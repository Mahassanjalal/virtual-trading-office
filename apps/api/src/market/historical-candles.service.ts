import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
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

const SYMBOLS = ['BTC/USD', 'ETH/USD', 'SOL/USD'];
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'];
const TIMEFRAME_MS: Record<string, number> = { '1m':60_000, '5m':300_000, '15m':900_000, '1h':3_600_000, '4h':14_400_000, '1d':86_400_000 };

@Injectable()
export class HistoricalCandlesService implements OnModuleInit, OnModuleDestroy {
  private readonly batches = new Map<string, StoredCandleBatch>();
  private ingestionTimer?: ReturnType<typeof setInterval>;
  private ingestionInProgress = false;

  constructor(private readonly persistence: PersistenceService, private readonly binance: BinanceMarketDataProvider) {}

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (this.persistence.isEnabled()) {
      const rows = await this.persistence.transaction(async client => {
        const result = await client.query<{
          symbol: string; timeframe: string; candle_at: Date | string;
          open: string; high: string; low: string; close: string; volume: string;
        }>(`SELECT symbol, timeframe, candle_at, open::text, high::text, low::text,
            close::text, volume::text FROM vto_market_candles
           WHERE candle_at >= NOW() - INTERVAL '180 days'
           ORDER BY symbol, timeframe, candle_at`);
        return result.rows;
      });
      for (const row of rows) {
        const key = this.key(row.symbol, row.timeframe);
        const batch = this.batches.get(key) ?? {
          symbol: row.symbol, timeframe: row.timeframe, candles: [], updatedAt: new Date().toISOString(),
        };
        batch.candles.push({
          timestamp: row.candle_at instanceof Date ? row.candle_at.toISOString() : new Date(row.candle_at).toISOString(),
          open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume),
        });
        this.batches.set(key, batch);
      }
    } else {
      const saved = await this.persistence.load<StoredCandleBatch[]>('market.historical-candles');
      saved?.forEach(batch => this.batches.set(this.key(batch.symbol, batch.timeframe), batch));
    }

    if (this.persistence.isEnabled() && process.env.MARKET_HISTORY_INGESTION_ENABLED !== 'false') {
      this.ingestionTimer = setInterval(() => void this.runScheduledIngestion(), 60_000);
      void this.runScheduledIngestion();
    }
  }

  onModuleDestroy(): void {
    if (this.ingestionTimer) clearInterval(this.ingestionTimer);
  }

  private key(symbol: string, timeframe: string): string { return `${symbol}::${timeframe}`; }

  private async store(
    symbol: string,
    timeframe: string,
    incoming: BacktestCandle[],
    provider: 'BINANCE' | 'MANUAL',
  ): Promise<StoredCandleBatch> {
    const key = this.key(symbol, timeframe);
    const prior = this.batches.get(key)?.candles ?? [];
    const merged = new Map<string, BacktestCandle>(prior.map(candle => [candle.timestamp, candle]));
    incoming.forEach(candle => merged.set(candle.timestamp, candle));
    const candles = [...merged.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-20000);
    const batch: StoredCandleBatch = { symbol, timeframe, candles, updatedAt: new Date().toISOString() };

    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(async client => {
        for (const candle of incoming) {
          await client.query(
            `INSERT INTO vto_market_candles(symbol, timeframe, candle_at, open, high, low, close, volume, provider)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT(symbol, timeframe, candle_at) DO UPDATE SET
               open=EXCLUDED.open, high=EXCLUDED.high, low=EXCLUDED.low, close=EXCLUDED.close,
               volume=EXCLUDED.volume, provider=EXCLUDED.provider, ingested_at=NOW()`,
            [symbol, timeframe, candle.timestamp, candle.open, candle.high, candle.low, candle.close, candle.volume ?? 0, provider],
          );
        }
      });
    } else {
      const next = [...this.batches.entries()].filter(([entryKey]) => entryKey !== key).map(([, value]) => value).concat(batch);
      await this.persistence.save('market.historical-candles', next);
    }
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
    return this.store(input.symbol, input.timeframe, incoming, 'MANUAL');
  }

  async ingestFromProvider(symbol: string, timeframe: string, limit = 500, startTime?: number): Promise<StoredCandleBatch> {
    const incoming = await this.binance.fetchCandles(symbol, timeframe, limit, startTime);
    const batch = await this.store(symbol, timeframe, incoming, 'BINANCE');
    await this.recordProviderSuccess();
    return batch;
  }

  private async runScheduledIngestion(): Promise<void> {
    if (this.ingestionInProgress || !this.persistence.isEnabled()) return;
    this.ingestionInProgress = true;
    const minute = new Date().getUTCMinutes();
    const due = TIMEFRAMES.filter(timeframe => {
      if (timeframe === '1m') return true;
      if (timeframe === '5m') return minute % 5 === 0;
      if (timeframe === '15m') return minute % 15 === 0;
      if (timeframe === '1h') return minute === 0;
      if (timeframe === '4h') return minute === 0 && new Date().getUTCHours() % 4 === 0;
      return minute === 0 && new Date().getUTCHours() === 0;
    });
    try {
      for (const timeframe of due) {
        const results = await Promise.allSettled(SYMBOLS.map(async symbol => {
          const last = this.batches.get(this.key(symbol,timeframe))?.candles.at(-1);
          const interval = TIMEFRAME_MS[timeframe];
          const nextStart = last ? Date.parse(last.timestamp)+interval : undefined;
          const gapDetected = nextStart !== undefined && Date.now()-nextStart > interval*2;
          return this.ingestFromProvider(symbol,timeframe,gapDetected?1000:3,gapDetected?nextStart:undefined);
        }));
        const failure = results.find(result => result.status === 'rejected');
        if (failure?.status === 'rejected') await this.recordProviderFailure(failure.reason);
      }
    } finally {
      this.ingestionInProgress = false;
    }
  }

  private async recordProviderSuccess(): Promise<void> {
    await this.persistence.transaction(async client => {
      await client.query(
        `INSERT INTO vto_provider_health(provider,status,last_success_at,consecutive_failures,last_error,updated_at)
         VALUES('BINANCE','HEALTHY',NOW(),0,NULL,NOW())
         ON CONFLICT(provider) DO UPDATE SET status='HEALTHY',last_success_at=NOW(),
           consecutive_failures=0,last_error=NULL,updated_at=NOW()`,
      );
    });
  }

  private async recordProviderFailure(error: unknown): Promise<void> {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    await this.persistence.transaction(async client => {
      await client.query(
        `INSERT INTO vto_provider_health(provider,status,last_error_at,consecutive_failures,last_error,updated_at)
         VALUES('BINANCE','DEGRADED',NOW(),1,$1,NOW())
         ON CONFLICT(provider) DO UPDATE SET status=CASE WHEN vto_provider_health.consecutive_failures >= 4 THEN 'DOWN' ELSE 'DEGRADED' END,
           last_error_at=NOW(),consecutive_failures=vto_provider_health.consecutive_failures+1,
           last_error=EXCLUDED.last_error,updated_at=NOW()`,
        [message],
      );
    });
  }

  get(symbol: string, timeframe: string, limit = 20000): StoredCandleBatch | null {
    const batch = this.batches.get(this.key(symbol, timeframe));
    if (!batch) return null;
    return { ...batch, candles: batch.candles.slice(-Math.max(1, Math.min(20000, Math.trunc(limit) || 20000))) };
  }
}

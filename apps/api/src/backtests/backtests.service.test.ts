import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { BacktestsService } from './backtests.service';
import { PersistenceService } from '../persistence/persistence.service';

const candles = Array.from({ length: 40 }, (_, i) => {
  const close = 100 + i;
  return { timestamp: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(), open: close - 0.5, high: close + 1, low: close - 1, close };
});

describe('saved backtest runs', () => {
  it('persists bounded run summaries and lists newest first', async () => {
    let saved: unknown = null;
    const persistence = {
      load: async () => null,
      save: async (_key: string, value: unknown) => { saved = value; },
    } as unknown as PersistenceService;
    const service = new BacktestsService(persistence);
    const first = await service.run({ strategy: 'Trend following', candles, options: { startingCashUsd: 10000 } });
    expect(first.runId).toBeTruthy();
    expect(first.candleCount).toBe(40);
    expect(service.list()[0].id).toBe(first.id);
    expect(saved).toEqual(service.list());
  });

  it('does not update in-memory history when durable save fails', async () => {
    const persistence = {
      load: async () => null,
      save: async () => { throw new Error('database unavailable'); },
    } as unknown as PersistenceService;
    const service = new BacktestsService(persistence);
    await expect(service.run({ strategy: 'Trend following', candles })).rejects.toThrow('database unavailable');
    expect(service.list()).toHaveLength(0);
  });
});

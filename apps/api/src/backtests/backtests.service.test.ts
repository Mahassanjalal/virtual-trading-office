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
      isEnabled: () => false,
      load: async () => null,
      save: async (_key: string, value: unknown) => { saved = value; },
    } as unknown as PersistenceService;
    const service = new BacktestsService(persistence);
    const first = await service.run({ strategy: 'Trend following', candles, options: { startingCashUsd: 10000 } });
    expect(first.runId).toBeTruthy();
    expect(first.candles).toBe(40);
    const history = await service.list();
    expect(history[0].id).toBe(first.runId);
    expect(saved).toEqual(history);
  });

  it('does not update in-memory history when durable save fails', async () => {
    const persistence = {
      isEnabled: () => false,
      load: async () => null,
      save: async () => { throw new Error('database unavailable'); },
    } as unknown as PersistenceService;
    const service = new BacktestsService(persistence);
    await expect(service.run({ strategy: 'Trend following', candles })).rejects.toThrow('database unavailable');
    expect(await service.list()).toHaveLength(0);
  });

  it('keeps persisted histories separate for different accounts', async () => {
    const store = new Map<string, unknown>();
    const persistence = {
      isEnabled: () => false,
      load: async (key: string) => store.get(key) ?? null,
      save: async (key: string, value: unknown) => { store.set(key, value); },
    } as unknown as PersistenceService;
    const service = new BacktestsService(persistence);
    const accountA = await service.run({ strategy: 'Trend following', candles }, 'paper-a');
    const accountB = await service.run({ strategy: 'Trend following', candles }, 'paper-b');
    expect((await service.list('paper-a')).map(run => run.id)).toEqual([accountA.runId]);
    expect((await service.list('paper-b')).map(run => run.id)).toEqual([accountB.runId]);
  });
});

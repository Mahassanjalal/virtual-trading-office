import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { runBacktest, runWalkForward, type BacktestCandle, type BacktestOptions, type WalkForwardOptions } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import type { RunBacktestDto, RunWalkForwardDto } from './backtest.dto';

export interface BacktestRunResponse extends ReturnType<typeof runBacktest> { runId: string; createdAt: string; }

export interface SavedBacktestRun {
  id: string;
  strategy: string;
  candleCount: number;
  firstCandleAt: string;
  lastCandleAt: string;
  options: BacktestOptions;
  result: ReturnType<typeof runBacktest>;
  createdAt: string;
}

export interface SavedWalkForwardRun {
  id: string;
  strategy: string;
  candleCount: number;
  options: WalkForwardOptions;
  result: ReturnType<typeof runWalkForward>;
  createdAt: string;
}

@Injectable()
export class BacktestsService implements OnModuleInit {
  private readonly runsByAccount = new Map<string, SavedBacktestRun[]>();
  constructor(private readonly persistence: PersistenceService) {}

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (!this.persistence.isEnabled()) {
      const legacy = await this.persistence.load<SavedBacktestRun[]>('backtests.history');
      if (legacy) this.runsByAccount.set('default-paper', legacy);
    }
  }

  async list(accountId = 'default-paper'): Promise<SavedBacktestRun[]> {
    if (this.persistence.isEnabled()) {
      const rows = await this.persistence.transaction(client => client.query<{ result: SavedBacktestRun }>(
        `SELECT result FROM vto_backtest_runs
         WHERE owner_id=$1 AND result->>'kind' IS DISTINCT FROM 'walk-forward'
         ORDER BY created_at DESC LIMIT 50`, [accountId],
      ));
      return rows.rows.map(row => row.result);
    }
    if (!this.runsByAccount.has(accountId)) {
      const key = accountId === 'default-paper' ? 'backtests.history' : `backtests.history.${accountId}`;
      this.runsByAccount.set(accountId, (await this.persistence.load<SavedBacktestRun[]>(key)) ?? []);
    }
    return (this.runsByAccount.get(accountId) ?? []).slice(0, 50);
  }

  async runWalkForward(input: RunWalkForwardDto, accountId = 'default-paper') {
    let result: ReturnType<typeof runWalkForward>;
    try {
      result = runWalkForward(input.strategy, input.candles as BacktestCandle[], input.options as WalkForwardOptions | undefined);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid walk-forward input.');
    }
    const run: SavedWalkForwardRun = {
      id: randomUUID(), strategy: input.strategy, candleCount: input.candles.length,
      options: input.options ?? {}, result, createdAt: new Date().toISOString(),
    };
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(client => client.query(
        `INSERT INTO vto_backtest_runs(run_id,owner_id,strategy,parameters,result)
         VALUES($1,$2,$3,$4::jsonb,$5::jsonb)`,
        [run.id,accountId,run.strategy,JSON.stringify(run.options),JSON.stringify({...run,kind:'walk-forward'})],
      ));
    } else {
      const key = `backtests.walk-forward.history.${accountId}`;
      const history = (await this.persistence.load<SavedWalkForwardRun[]>(key)) ?? [];
      await this.persistence.save(key,[run,...history].slice(0,50));
    }
    return { ...result, runId: run.id, createdAt: run.createdAt };
  }

  async run(input: RunBacktestDto, accountId = 'default-paper'): Promise<BacktestRunResponse> {
    let result: ReturnType<typeof runBacktest>;
    try {
      result = runBacktest(input.strategy, input.candles as BacktestCandle[], input.options as BacktestOptions | undefined);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid backtest input.');
    }
    const run: SavedBacktestRun = {
      id: randomUUID(), strategy: input.strategy, candleCount: input.candles.length,
      firstCandleAt: input.candles[0].timestamp, lastCandleAt: input.candles[input.candles.length - 1].timestamp,
      options: input.options ?? {}, result, createdAt: new Date().toISOString(),
    };
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(client => client.query(
        `INSERT INTO vto_backtest_runs(run_id,owner_id,strategy,parameters,result)
         VALUES($1,$2,$3,$4::jsonb,$5::jsonb)`,
        [run.id,accountId,run.strategy,JSON.stringify(run.options),JSON.stringify(run)],
      ));
    } else {
      const key = accountId === 'default-paper' ? 'backtests.history' : `backtests.history.${accountId}`;
      const next = [run,...(this.runsByAccount.get(accountId) ?? await this.list(accountId))].slice(0,50);
      await this.persistence.save(key,next);
      this.runsByAccount.set(accountId,next);
    }
    return { ...result, runId: run.id, createdAt: run.createdAt };
  }
}

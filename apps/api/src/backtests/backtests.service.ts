import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { runBacktest, type BacktestCandle, type BacktestOptions } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import type { RunBacktestDto } from './backtest.dto';

export interface BacktestRunResponse extends ReturnType<typeof runBacktest> { runId: string; createdAt: string; }\n\nexport interface SavedBacktestRun {
  id: string;
  strategy: string;
  candleCount: number;
  firstCandleAt: string;
  lastCandleAt: string;
  options: BacktestOptions;
  result: ReturnType<typeof runBacktest>;
  createdAt: string;
}

@Injectable()
export class BacktestsService implements OnModuleInit {
  private runs: SavedBacktestRun[] = [];
  constructor(private readonly persistence: PersistenceService) {}

  async onModuleInit(): Promise<void> {
    this.runs = (await this.persistence.load<SavedBacktestRun[]>('backtests.history')) ?? [];
  }

  list(): SavedBacktestRun[] {
    return this.runs.slice(0, 50);
  }

  async run(input: RunBacktestDto): Promise<BacktestRunResponse> {
    let result: ReturnType<typeof runBacktest>;
    try {
      result = runBacktest(input.strategy, input.candles as BacktestCandle[], input.options as BacktestOptions | undefined);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid backtest input.');
    }
    const run: SavedBacktestRun = {
      id: randomUUID(),
      strategy: input.strategy,
      candleCount: input.candles.length,
      firstCandleAt: input.candles[0].timestamp,
      lastCandleAt: input.candles[input.candles.length - 1].timestamp,
      options: input.options ?? {},
      result,
      createdAt: new Date().toISOString(),
    };
    const next = [run, ...this.runs].slice(0, 50);
    await this.persistence.save('backtests.history', next);
    this.runs = next;
    return { ...result, runId: run.id, createdAt: run.createdAt };
  }
}

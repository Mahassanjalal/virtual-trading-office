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

  async runWalkForward(input: RunWalkForwardDto) {\n    let result: ReturnType<typeof runWalkForward>;\n    try {\n      result = runWalkForward(input.strategy, input.candles as BacktestCandle[], input.options as WalkForwardOptions | undefined);\n    } catch (error) {\n      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid walk-forward input.');\n    }\n    const run: SavedWalkForwardRun = {\n      id: randomUUID(),\n      strategy: input.strategy,\n      candleCount: input.candles.length,\n      options: input.options ?? {},\n      result,\n      createdAt: new Date().toISOString(),\n    };\n    const history = (await this.persistence.load<SavedWalkForwardRun[]>('backtests.walk-forward.history')) ?? [];\n    await this.persistence.save('backtests.walk-forward.history', [run, ...history].slice(0, 50));\n    return { ...result, runId: run.id, createdAt: run.createdAt };\n  }\n\n  async run(input: RunBacktestDto): Promise<BacktestRunResponse> {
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


export interface SavedWalkForwardRun {
  id: string;
  strategy: string;
  candleCount: number;
  options: WalkForwardOptions;
  result: ReturnType<typeof runWalkForward>;
  createdAt: string;
}

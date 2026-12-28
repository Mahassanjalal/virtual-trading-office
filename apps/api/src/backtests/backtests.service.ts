import { BadRequestException, Injectable } from '@nestjs/common';
import { runBacktest, type BacktestCandle, type BacktestOptions } from '@vto/trading-domain';
import type { RunBacktestDto } from './backtest.dto';

@Injectable()
export class BacktestsService {
  run(input: RunBacktestDto) {
    try {
      return runBacktest(input.strategy, input.candles as BacktestCandle[], input.options as BacktestOptions | undefined);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid backtest input.');
    }
  }
}

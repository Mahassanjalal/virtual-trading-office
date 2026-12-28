import { Body, Controller, Post } from '@nestjs/common';
import { RunBacktestDto } from './backtest.dto';
import { BacktestsService } from './backtests.service';

@Controller('backtests')
export class BacktestsController {
  constructor(private readonly backtests: BacktestsService) {}

  @Post()
  run(@Body() input: RunBacktestDto) {
    return this.backtests.run(input);
  }
}

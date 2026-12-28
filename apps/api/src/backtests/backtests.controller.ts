import { Body, Controller, Get, Post } from '@nestjs/common';
import { RunBacktestDto, RunWalkForwardDto } from './backtest.dto';
import { BacktestsService } from './backtests.service';
import { Roles } from '../auth/roles.decorator';

@Controller('backtests')
export class BacktestsController {
  constructor(private readonly backtests: BacktestsService) {}

  @Get()
  list() {
    return this.backtests.list();
  }

  @Roles('OWNER', 'ADMIN', 'RESEARCHER')
  @Post('walk-forward')
  runWalkForward(@Body() input: RunWalkForwardDto) {
    return this.backtests.runWalkForward(input);
  }

  @Roles('OWNER', 'ADMIN', 'RESEARCHER')
  @Post()
  run(@Body() input: RunBacktestDto) {
    return this.backtests.run(input);
  }
}

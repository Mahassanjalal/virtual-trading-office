import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { RunBacktestDto, RunWalkForwardDto } from './backtest.dto';
import { BacktestsService } from './backtests.service';
import { Roles } from '../auth/roles.decorator';

type AuthRequest = Request & { user: AuthenticatedUser };

@Controller('backtests')
export class BacktestsController {
  constructor(private readonly backtests: BacktestsService) {}

  @Get()
  list(@Req() request: AuthRequest) {
    return this.backtests.list(request.user.accountId);
  }

  @Roles('OWNER', 'ADMIN', 'RESEARCHER')
  @Post('walk-forward')
  runWalkForward(@Body() input: RunWalkForwardDto, @Req() request: AuthRequest) {
    return this.backtests.runWalkForward(input, request.user.accountId);
  }

  @Roles('OWNER', 'ADMIN', 'RESEARCHER')
  @Post()
  run(@Body() input: RunBacktestDto, @Req() request: AuthRequest) {
    return this.backtests.run(input, request.user.accountId);
  }
}

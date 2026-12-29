import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { Roles } from '../auth/roles.decorator';
import { UpdateRiskPolicyDto } from './risk.dto';
import { RiskService } from './risk.service';
import type { AccountRiskPolicy } from './risk-policy';
import type { AccountBreakersView, BreakerState } from './risk.repository';

type AuthRequest = Request & { user: AuthenticatedUser };

@Controller('risk')
export class RiskController {
  constructor(private readonly risk: RiskService) {}

  @Get('policy')
  getPolicy(@Req() request: AuthRequest): Promise<AccountRiskPolicy> {
    return this.risk.getPolicy(request.user.accountId);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('policy')
  updatePolicy(
    @Req() request: AuthRequest, @Body() body: UpdateRiskPolicyDto,
  ): Promise<AccountRiskPolicy> {
    return this.risk.updatePolicy(request.user.accountId, body, request.user.userId);
  }

  @Get('breakers')
  listBreakers(@Req() request: AuthRequest): Promise<AccountBreakersView> {
    return this.risk.listBreakers(request.user.accountId);
  }

  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('breakers/:breaker/reset')
  resetBreaker(@Req() request: AuthRequest, @Param('breaker') breaker: string): Promise<BreakerState> {
    return this.risk.resetBreaker(request.user.accountId, breaker, request.user.userId);
  }
}

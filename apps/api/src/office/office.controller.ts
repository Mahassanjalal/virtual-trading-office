import { Controller, Get, Post } from '@nestjs/common';
import type { OfficeEvent, PortfolioSnapshot } from '@vto/contracts';
import { OfficeService } from './office.service';
import { Roles } from '../auth/roles.decorator';
import { Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';

@Controller()
export class OfficeController {
  constructor(private readonly office: OfficeService) {}
  @Get('portfolio') getPortfolio(): PortfolioSnapshot { return this.office.getPortfolio(); }
  @Get('events') getEvents(@Req() request: Request): Promise<OfficeEvent[]> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.office.listEvents(user.accountId);
  }
  @Roles('OWNER', 'ADMIN', 'OPERATOR', 'RESEARCHER', 'VIEWER')
  @Post('risk/kill-switch') async killSwitch(): Promise<{ active: true; message: string }> {
    await this.office.activateKillSwitch();
    return { active: true, message: 'Paper order submission blocked until operator resumes.' };
  }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('risk/resume') async resume(): Promise<{ active: false; message: string }> {
    await this.office.resumePaperTrading();
    return { active: false, message: 'Paper mode resumed. Live trading remains disabled.' };
  }
}

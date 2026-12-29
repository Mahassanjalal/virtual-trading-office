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
  @Get('portfolio') async getPortfolio(@Req() request: Request): Promise<PortfolioSnapshot> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    await this.office.refreshAccount(user.accountId);
    return this.office.getPortfolio(user.accountId);
  }
  @Get('events') getEvents(@Req() request: Request): Promise<OfficeEvent[]> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.office.listEvents(user.accountId);
  }
  @Get('risk/status')
  async riskStatus(@Req() request: Request): Promise<{active:boolean;mode:'PAPER';accountId:string}> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    await this.office.refreshAccount(user.accountId);
    return {active:this.office.isKillSwitchActive(user.accountId),mode:'PAPER',accountId:user.accountId};
  }

  @Roles('OWNER', 'ADMIN', 'OPERATOR', 'RESEARCHER', 'VIEWER')
  @Post('risk/kill-switch') async killSwitch(@Req() request: Request): Promise<{ active: true; message: string }> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    await this.office.activateKillSwitch(user.accountId);
    return { active: true, message: 'Paper order submission blocked until operator resumes.' };
  }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('risk/resume') async resume(@Req() request: Request): Promise<{ active: false; message: string }> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    await this.office.resumePaperTrading(user.accountId);
    return { active: false, message: 'Paper mode resumed. Live trading remains disabled.' };
  }
}

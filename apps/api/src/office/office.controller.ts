import { Body, Controller, Get, Post } from '@nestjs/common';
import type { OfficeEvent, PortfolioSnapshot } from '@vto/contracts';
import { OfficeService } from './office.service';

@Controller()
export class OfficeController {
  constructor(private readonly office: OfficeService) {}
  @Get('portfolio') getPortfolio(): PortfolioSnapshot { return this.office.getPortfolio(); }
  @Get('events') getEvents(): OfficeEvent[] { return this.office.listEvents(); }
  @Post('risk/kill-switch') async killSwitch(): Promise<{ active: true; message: string }> {
    await this.office.activateKillSwitch();
    return { active: true, message: 'Paper order submission blocked until operator resumes.' };
  }
  @Post('risk/resume') async resume(): Promise<{ active: false; message: string }> {
    await this.office.resumePaperTrading();
    return { active: false, message: 'Paper mode resumed. Live trading remains disabled.' };
  }
}

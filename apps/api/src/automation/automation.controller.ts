import { Controller, Get, Post } from '@nestjs/common';
import type { AutomationStatus } from '@vto/contracts';
import { AutomationService } from './automation.service';

@Controller('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}
  @Get('status') status(): AutomationStatus { return this.automation.status(); }
  @Post('start') start(): AutomationStatus { return this.automation.start(); }
  @Post('stop') stop(): AutomationStatus { return this.automation.stop(); }
}

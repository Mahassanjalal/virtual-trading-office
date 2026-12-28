import { ConflictException, Controller, Get, Post } from '@nestjs/common';
import type { AutomationStatus } from '@vto/contracts';
import { AutomationService } from './automation.service';

@Controller('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}
  @Get('status') status(): AutomationStatus { return this.automation.status(); }
  @Post('start') start(): AutomationStatus { try { return this.automation.start(); } catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Cannot start automation'); } }
  @Post('stop') stop(): AutomationStatus { return this.automation.stop(); }
}

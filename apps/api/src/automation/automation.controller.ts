import { ConflictException, Controller, Get, Post } from '@nestjs/common';
import type { AutomationStatus } from '@vto/contracts';
import { AutomationService } from './automation.service';
import { Roles } from '../auth/roles.decorator';

@Controller('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}
  @Get('status') status(): AutomationStatus { return this.automation.status(); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('start') async start(): Promise<AutomationStatus> { try { return await this.automation.start(); } catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Cannot start automation'); } }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('stop') stop(): AutomationStatus { return this.automation.stop(); }
}

import { Controller, Get } from '@nestjs/common';
import type { SystemStatus } from '@vto/contracts';
import { OfficeService } from './office/office.service';

@Controller('health')
export class HealthController {
  constructor(private readonly office: OfficeService) {}
  @Get()
  getHealth(): SystemStatus {
    return { status: 'ok', mode: 'PAPER', liveTradingEnabled: false, killSwitchActive: this.office.isKillSwitchActive(), uptimeSeconds: Math.floor(process.uptime()), storage: 'IN_MEMORY' };
  }
}

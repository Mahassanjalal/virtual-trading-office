import { Controller, Get } from '@nestjs/common';
import type { SystemStatus } from '@vto/contracts';
import { OfficeService } from './office/office.service';
import { PersistenceService } from './persistence/persistence.service';
import { Public } from './auth/public.decorator';
import { Public } from './auth/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private readonly office: OfficeService, private readonly persistence: PersistenceService) {}
  @Public()
  @Public()
  @Get()
  getHealth(): SystemStatus {
    return { status: 'ok', mode: 'PAPER', liveTradingEnabled: false, killSwitchActive: this.office.isKillSwitchActive(),
      uptimeSeconds: Math.floor(process.uptime()), storage: this.persistence.isEnabled() ? 'POSTGRES' : 'IN_MEMORY' };
  }
}

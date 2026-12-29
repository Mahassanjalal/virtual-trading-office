import { Module } from '@nestjs/common';
import { OfficeModule } from '../office/office.module';
import { RiskController } from './risk.controller';
import { RiskRepository } from './risk.repository';
import { RiskService } from './risk.service';

@Module({
  imports: [OfficeModule],
  controllers: [RiskController],
  providers: [RiskRepository, RiskService],
  exports: [RiskRepository, RiskService],
})
export class RiskModule {}

import { Module } from '@nestjs/common';
import { AgentsModule } from './agents/agents.module';
import { OrdersModule } from './orders/orders.module';
import { OfficeModule } from './office/office.module';
import { MarketModule } from './market/market.module';
import { AutomationModule } from './automation/automation.module';
import { BacktestsModule } from './backtests/backtests.module';
import { HealthController } from './health.controller';
import { PersistenceModule } from './persistence/persistence.module';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { ResearchModule } from './research/research.module';
import { RiskModule } from './risk/risk.module';
import { AuditModule } from './audit/audit.module';
import { APP_GUARD } from '@nestjs/core';

@Module({ imports: [PersistenceModule, AuthModule, ResearchModule, RiskModule, AuditModule, AgentsModule, OrdersModule, OfficeModule, MarketModule, AutomationModule, BacktestsModule], controllers: [HealthController], providers: [{ provide: APP_GUARD, useExisting: AuthGuard }] })
export class AppModule {}

import { Module } from '@nestjs/common';
import { AgentsModule } from './agents/agents.module';
import { OrdersModule } from './orders/orders.module';
import { OfficeModule } from './office/office.module';
import { MarketModule } from './market/market.module';
import { AutomationModule } from './automation/automation.module';
import { BacktestsModule } from './backtests/backtests.module';
import { HealthController } from './health.controller';
import { PersistenceModule } from './persistence/persistence.module';

@Module({ imports: [PersistenceModule, AgentsModule, OrdersModule, OfficeModule, MarketModule, AutomationModule, BacktestsModule], controllers: [HealthController] })
export class AppModule {}

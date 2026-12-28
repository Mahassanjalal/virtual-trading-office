import { Module } from '@nestjs/common';
import { AgentsModule } from './agents/agents.module';
import { OrdersModule } from './orders/orders.module';
import { OfficeModule } from './office/office.module';
import { MarketModule } from './market/market.module';
import { AutomationModule } from './automation/automation.module';
import { HealthController } from './health.controller';

@Module({ imports: [AgentsModule, OrdersModule, OfficeModule, MarketModule, AutomationModule], controllers: [HealthController] })
export class AppModule {}

import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { MarketModule } from '../market/market.module';
import { OfficeModule } from '../office/office.module';
import { OrdersModule } from '../orders/orders.module';
import { AutomationController } from './automation.controller';
import { AutomationService } from './automation.service';

@Module({ imports: [AgentsModule, MarketModule, OfficeModule, OrdersModule], controllers: [AutomationController], providers: [AutomationService], exports: [AutomationService] })
export class AutomationModule {}

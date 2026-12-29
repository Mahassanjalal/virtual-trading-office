import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { MarketModule } from '../market/market.module';
import { OfficeModule } from '../office/office.module';
import { RiskModule } from '../risk/risk.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { TradingRepository } from './trading.repository';
import { AgentPerformanceController } from './agent-performance.controller';
@Module({ imports: [AgentsModule, MarketModule, OfficeModule, RiskModule], controllers: [OrdersController, AgentPerformanceController], providers: [OrdersService, TradingRepository], exports: [OrdersService] })
export class OrdersModule {}

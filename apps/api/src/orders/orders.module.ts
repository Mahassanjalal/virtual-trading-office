import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { OfficeModule } from '../office/office.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AgentPerformanceController } from './agent-performance.controller';
@Module({ imports: [AgentsModule, OfficeModule], controllers: [OrdersController, AgentPerformanceController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}

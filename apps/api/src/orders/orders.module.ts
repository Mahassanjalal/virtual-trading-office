import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { OfficeModule } from '../office/office.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
@Module({ imports: [AgentsModule, OfficeModule], controllers: [OrdersController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}

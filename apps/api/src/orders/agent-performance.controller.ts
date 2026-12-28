import { Controller, Get, Param } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { OfficeService } from '../office/office.service';
import { OrdersService } from './orders.service';

@Controller('agents')
export class AgentPerformanceController {
  constructor(private readonly agents: AgentsService, private readonly orders: OrdersService, private readonly office: OfficeService) {}

  @Get(':id/performance')
  async get(@Param('id') id: string) {
    await this.agents.get(id);
    const orders = this.orders.listForAgent(id);
    const filled = orders.filter(order => order.status === 'FILLED');
    const rejected = orders.filter(order => order.status === 'REJECTED');
    const positions = this.office.getPositions().filter(position => position.agentId === id);
    return {
      agentId: id,
      orderCount: orders.length,
      filledOrders: filled.length,
      rejectedOrders: rejected.length,
      fillRatePct: orders.length ? Math.round((filled.length / orders.length) * 10000) / 100 : 0,
      tradedNotionalUsd: Math.round(filled.reduce((sum, order) => sum + order.notionalUsd, 0) * 100) / 100,
      feesUsd: Math.round(filled.reduce((sum, order) => sum + order.feesUsd, 0) * 100) / 100,
      openPositions: positions,
      unrealizedPnlUsd: Math.round(positions.reduce((sum, position) => sum + position.unrealizedPnlUsd, 0) * 100) / 100,
      lastOrderAt: orders[0]?.createdAt ?? null,
      note: 'Realized P&L is not attributed per agent in the current ledger schema; this endpoint intentionally does not estimate it.',
    };
  }
}

import { Body, Controller, Get, Post } from '@nestjs/common';
import type { PaperOrder } from '@vto/contracts';
import { CreateOrderDto } from './create-order.dto';
import { OrdersService } from './orders.service';
import { Roles } from '../auth/roles.decorator';
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(): PaperOrder[] { return this.orders.list(); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post() create(@Body() proposal: CreateOrderDto): Promise<PaperOrder> { return this.orders.submit(proposal); }
}

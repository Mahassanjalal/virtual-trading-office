import { Body, Controller, Get, Post } from '@nestjs/common';
import type { PaperOrder } from '@vto/contracts';
import { CreateOrderDto } from './create-order.dto';
import { OrdersService } from './orders.service';
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(): PaperOrder[] { return this.orders.list(); }
  @Post() create(@Body() proposal: CreateOrderDto): Promise<PaperOrder> { return this.orders.submit(proposal); }
}

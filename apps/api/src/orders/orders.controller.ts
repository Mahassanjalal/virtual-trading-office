import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { PaperOrder } from '@vto/contracts';
import { CreateOrderDto } from './create-order.dto';
import { OrdersService } from './orders.service';
import { Roles } from '../auth/roles.decorator';
import { CancelPaperOrderDto, PaperFillDto } from './order-lifecycle.dto';
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() async list(): Promise<PaperOrder[]> { await this.orders.refresh(); return this.orders.list(); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post() create(@Body() proposal: CreateOrderDto): Promise<PaperOrder> { return this.orders.submit(proposal); }
  @Roles('OWNER','ADMIN','OPERATOR')
  @Post(':id/fills')
  fill(@Param('id') id: string, @Body() input: PaperFillDto) {
    return this.orders.applyFill(id, input.quantity, input.referencePrice);
  }

  @Roles('OWNER','ADMIN','OPERATOR')
  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() input: CancelPaperOrderDto) {
    return this.orders.cancel(id, input.reason);
  }
}


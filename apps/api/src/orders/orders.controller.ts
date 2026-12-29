import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { PaperOrder } from '@vto/contracts';
import { CreateOrderDto } from './create-order.dto';
import { OrdersService } from './orders.service';
import { Roles } from '../auth/roles.decorator';
import { CancelPaperOrderDto, PaperFillDto } from './order-lifecycle.dto';
type AuthRequest = Request & { user: AuthenticatedUser };

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() async list(@Req() request: AuthRequest): Promise<PaperOrder[]> { const accountId=request.user.accountId; await this.orders.refresh(accountId); return this.orders.list(accountId); }
  @Get('reconciliation') reconciliation(@Req() request: AuthRequest) { return this.orders.reconcile(request.user.accountId); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post() create(@Body() proposal: CreateOrderDto, @Req() request: AuthRequest): Promise<PaperOrder> { return this.orders.submit(proposal, request.user.accountId, { actorUserId: request.user.userId }); }
  @Roles('OWNER','ADMIN','OPERATOR')
  @Post(':id/fills')
  fill(@Param('id') id: string, @Body() input: PaperFillDto, @Req() request: AuthRequest) {
    return this.orders.applyFill(id, input.quantity, input.referencePrice, request.user.accountId);
  }

  @Roles('OWNER','ADMIN','OPERATOR')
  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() input: CancelPaperOrderDto, @Req() request: AuthRequest) {
    return this.orders.cancel(id, input.reason, request.user.accountId);
  }
}


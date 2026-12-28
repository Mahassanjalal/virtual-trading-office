import { IsIn, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { PAPER_SYMBOL_ALLOWLIST } from '@vto/trading-domain';
export class CreateOrderDto {
  @IsOptional() @IsString() agentId?: string;
  @IsString() @IsIn([...PAPER_SYMBOL_ALLOWLIST]) symbol!: string;
  @IsString() @IsIn(['BUY', 'SELL']) side!: 'BUY' | 'SELL';
  @IsNumber() @Min(0.000001) quantity!: number;
  @IsNumber() @Min(0.01) limitPrice!: number;
  @IsString() @IsUUID() idempotencyKey!: string;
  @IsOptional() @IsIn(['MARKET','LIMIT']) orderType?: 'MARKET'|'LIMIT';
  @IsOptional() @IsIn(['IOC','GTC','FOK']) timeInForce?: 'IOC'|'GTC'|'FOK';
}

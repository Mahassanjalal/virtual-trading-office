import { IsIn, IsOptional, IsString, MaxLength, MinLength, IsNumber, Min, Max, IsObject } from 'class-validator';
import { PAPER_SYMBOL_ALLOWLIST } from '@vto/trading-domain';
export class CreateAgentDto {
  @IsString() @MinLength(2) @MaxLength(32) name!: string;
  @IsString() @IsIn([...PAPER_SYMBOL_ALLOWLIST]) symbol!: string;
  @IsString() @MinLength(2) @MaxLength(64) strategy!: string;
  @IsOptional() @IsNumber() @Min(1) @Max(1000) riskBudgetUsd?: number;\n  @IsOptional() @IsObject() strategyParameters?: Record<string,number>;
}

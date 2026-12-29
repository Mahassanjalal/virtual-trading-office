import { IsNumber, IsObject, IsOptional, Max, Min } from 'class-validator';

export class UpdateAgentConfigDto {
  @IsOptional() @IsObject()
  strategyParameters?: Record<string,number>;

  @IsOptional() @IsNumber() @Min(1) @Max(1000)
  riskBudgetUsd?: number;
}

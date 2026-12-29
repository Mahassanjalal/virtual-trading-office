import { IsInt, IsNumber, Max, Min } from 'class-validator';
import { ACCOUNT_RISK_POLICY_RULES } from './risk-policy';

const rules = ACCOUNT_RISK_POLICY_RULES;

export class UpdateRiskPolicyDto {
  @IsNumber() @Min(rules.maxOrderNotionalUsd.min) @Max(rules.maxOrderNotionalUsd.max)
  maxOrderNotionalUsd!: number;

  @IsInt() @Min(rules.maxOrdersPerDay.min) @Max(rules.maxOrdersPerDay.max)
  maxOrdersPerDay!: number;

  @IsNumber() @Min(rules.dailyLossLimitUsd.min) @Max(rules.dailyLossLimitUsd.max)
  dailyLossLimitUsd!: number;

  @IsNumber() @Min(rules.maxSymbolExposureUsd.min) @Max(rules.maxSymbolExposureUsd.max)
  maxSymbolExposureUsd!: number;

  @IsNumber() @Min(rules.maxPortfolioExposureUsd.min) @Max(rules.maxPortfolioExposureUsd.max)
  maxPortfolioExposureUsd!: number;

  @IsNumber() @Min(rules.maxAgentExposureUsd.min) @Max(rules.maxAgentExposureUsd.max)
  maxAgentExposureUsd!: number;

  @IsNumber() @Min(rules.maxDailyDrawdownPct.min) @Max(rules.maxDailyDrawdownPct.max)
  maxDailyDrawdownPct!: number;

  @IsInt() @Min(rules.maxOrdersInWindow.min) @Max(rules.maxOrdersInWindow.max)
  maxOrdersInWindow!: number;

  @IsInt() @Min(rules.orderRateWindowMs.min) @Max(rules.orderRateWindowMs.max)
  orderRateWindowMs!: number;

  @IsInt() @Min(rules.maxExecutionErrorsInWindow.min) @Max(rules.maxExecutionErrorsInWindow.max)
  maxExecutionErrorsInWindow!: number;

  @IsInt() @Min(rules.executionErrorWindowMs.min) @Max(rules.executionErrorWindowMs.max)
  executionErrorWindowMs!: number;
}

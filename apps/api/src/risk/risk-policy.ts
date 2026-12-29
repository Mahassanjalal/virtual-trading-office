import {
  PAPER_DAILY_LOSS_LIMIT_USD, PAPER_EXECUTION_ERROR_WINDOW_MS, PAPER_MAX_AGENT_EXPOSURE_USD,
  PAPER_MAX_DAILY_DRAWDOWN_PCT, PAPER_MAX_EXECUTION_ERRORS_IN_WINDOW, PAPER_MAX_ORDER_NOTIONAL_USD,
  PAPER_MAX_ORDERS_IN_WINDOW, PAPER_MAX_ORDERS_PER_DAY, PAPER_MAX_PORTFOLIO_EXPOSURE_USD,
  PAPER_MAX_SYMBOL_EXPOSURE_USD, PAPER_ORDER_RATE_WINDOW_MS,
} from '@vto/trading-domain';

/** Editable paper-mode risk policy for one account. Live trading is always disabled. */
export interface AccountRiskPolicy {
  accountId: string;
  maxOrderNotionalUsd: number;
  maxOrdersPerDay: number;
  dailyLossLimitUsd: number;
  maxSymbolExposureUsd: number;
  maxPortfolioExposureUsd: number;
  maxAgentExposureUsd: number;
  maxDailyDrawdownPct: number;
  maxOrdersInWindow: number;
  orderRateWindowMs: number;
  maxExecutionErrorsInWindow: number;
  executionErrorWindowMs: number;
  version: number;
  updatedByUserId?: string;
  updatedAt: string;
}

export type AccountRiskPolicyInput = Omit<AccountRiskPolicy, 'accountId' | 'version' | 'updatedByUserId' | 'updatedAt'>;

export function defaultRiskPolicyValues(): AccountRiskPolicyInput {
  return {
    maxOrderNotionalUsd: PAPER_MAX_ORDER_NOTIONAL_USD,
    maxOrdersPerDay: PAPER_MAX_ORDERS_PER_DAY,
    dailyLossLimitUsd: PAPER_DAILY_LOSS_LIMIT_USD,
    maxSymbolExposureUsd: PAPER_MAX_SYMBOL_EXPOSURE_USD,
    maxPortfolioExposureUsd: PAPER_MAX_PORTFOLIO_EXPOSURE_USD,
    maxAgentExposureUsd: PAPER_MAX_AGENT_EXPOSURE_USD,
    maxDailyDrawdownPct: PAPER_MAX_DAILY_DRAWDOWN_PCT,
    maxOrdersInWindow: PAPER_MAX_ORDERS_IN_WINDOW,
    orderRateWindowMs: PAPER_ORDER_RATE_WINDOW_MS,
    maxExecutionErrorsInWindow: PAPER_MAX_EXECUTION_ERRORS_IN_WINDOW,
    executionErrorWindowMs: PAPER_EXECUTION_ERROR_WINDOW_MS,
  };
}

export function defaultRiskPolicy(accountId: string): AccountRiskPolicy {
  return { accountId, ...defaultRiskPolicyValues(), version: 0, updatedAt: new Date(0).toISOString() };
}

interface PolicyFieldRule { min: number; max: number; integer?: boolean }
export const ACCOUNT_RISK_POLICY_RULES: Record<keyof AccountRiskPolicyInput, PolicyFieldRule> = {
  maxOrderNotionalUsd: { min: 1, max: 100_000 },
  maxOrdersPerDay: { min: 1, max: 10_000, integer: true },
  dailyLossLimitUsd: { min: 1, max: 1_000_000 },
  maxSymbolExposureUsd: { min: 1, max: 10_000_000 },
  maxPortfolioExposureUsd: { min: 1, max: 10_000_000 },
  maxAgentExposureUsd: { min: 1, max: 10_000_000 },
  maxDailyDrawdownPct: { min: 0.1, max: 100 },
  maxOrdersInWindow: { min: 1, max: 1_000, integer: true },
  orderRateWindowMs: { min: 1_000, max: 86_400_000, integer: true },
  maxExecutionErrorsInWindow: { min: 1, max: 1_000, integer: true },
  executionErrorWindowMs: { min: 1_000, max: 86_400_000, integer: true },
};

/** Validates and normalizes policy fields. Throws with a field-specific message. */
export function validateRiskPolicyValues(input: Partial<AccountRiskPolicyInput>): AccountRiskPolicyInput {
  const values = { ...defaultRiskPolicyValues(), ...input };
  for (const key of Object.keys(ACCOUNT_RISK_POLICY_RULES) as (keyof AccountRiskPolicyInput)[]) {
    const value = values[key];
    const rule = ACCOUNT_RISK_POLICY_RULES[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a finite number.`);
    if (rule.integer && !Number.isInteger(value)) throw new Error(`${key} must be an integer.`);
    if (value < rule.min || value > rule.max) throw new Error(`${key} must be between ${rule.min} and ${rule.max}.`);
  }
  return values;
}

import type { PoolClient } from 'pg';
import type { OrderProposal, RiskDecision, RiskReason } from '@vto/contracts';
import { evaluatePaperOrder, type RiskContext } from '@vto/trading-domain';
import type { AccountRiskPolicy } from '../risk/risk-policy';

/** Automation run generation captured by a cycle; stop increments the stored generation. */
export interface AutomationToken { runGeneration: number; }

/** Runtime facts that cannot be read from the trading tables. */
export interface RiskRuntimeInputs {
  marketDataFresh?: boolean;
  executionErrorsInWindow?: number;
  /** Current mark price for a symbol. Falls back to average entry price when absent. */
  markPriceFor?: (symbol: string) => number | undefined;
  now?: Date;
}

/** Balance row as read with SELECT ... FOR UPDATE by the caller. */
export interface LockedBalance {
  starting_cash_usd: string;
  cash_usd: string;
  realized_pnl_usd: string;
  fees_usd?: string;
  orders_today: number;
  kill_switch_active: boolean;
}

export const LOCKED_BALANCE_COLUMNS = `starting_cash_usd::text,cash_usd::text,realized_pnl_usd::text,fees_usd::text,orders_today,kill_switch_active`;

/**
 * Rebuilds the complete extended risk context from rows read inside the caller's
 * transaction. The caller must already hold a row lock on the account balance so
 * that cash, positions, orders and kill-switch state cannot change concurrently.
 */
export async function evaluateLockedRisk(client: PoolClient, input: {
  accountId: string;
  proposal: OrderProposal;
  policy: AccountRiskPolicy;
  balance: LockedBalance;
  runtime?: RiskRuntimeInputs;
  agentRiskBudgetUsd?: number;
}): Promise<RiskDecision> {
  const { accountId, proposal, policy, balance, runtime = {}, agentRiskBudgetUsd } = input;
  const now = runtime.now ?? new Date();

  const positions = await client.query<{
    owner_key: string; symbol: string; quantity: string; average_entry_price: string;
  }>(
    'SELECT owner_key,symbol,quantity::text,average_entry_price::text FROM vto_positions WHERE account_id=$1',
    [accountId],
  );
  const windowStart = new Date(now.getTime() - policy.orderRateWindowMs);
  const recentOrders = await client.query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM vto_orders WHERE account_id=$1 AND created_at >= $2',
    [accountId, windowStart],
  );
  // Persisted breakers block every new order and fill until an operator resets them.
  const activeBreakers = await client.query<{ breaker: string }>(
    'SELECT breaker FROM vto_account_breakers WHERE account_id=$1 AND active=TRUE ORDER BY breaker',
    [accountId],
  );

  let symbolExposure = 0;
  let portfolioExposure = 0;
  let agentExposure = 0;
  for (const position of positions.rows) {
    const quantity = Number(position.quantity);
    const averageEntry = Number(position.average_entry_price);
    const mark = runtime.markPriceFor?.(position.symbol);
    const price = typeof mark === 'number' && Number.isFinite(mark) && mark > 0 ? mark : averageEntry;
    const value = quantity * price;
    portfolioExposure += value;
    if (position.symbol === proposal.symbol) symbolExposure += value;
    if (proposal.agentId && position.owner_key === proposal.agentId) agentExposure += value;
  }

  const cash = Number(balance.cash_usd);
  const startingCash = Number(balance.starting_cash_usd);
  const equity = cash + portfolioExposure;
  const lossFromStart = Math.max(0, startingCash - equity);
  const dailyDrawdownPct = startingCash > 0 ? (lossFromStart / startingCash) * 100 : 0;

  const context: RiskContext = {
    killSwitchActive: balance.kill_switch_active,
    liveTradingEnabled: false,
    ordersToday: balance.orders_today,
    dailyLossUsd: lossFromStart,
    maxOrderNotionalUsd: policy.maxOrderNotionalUsd,
    maxOrdersPerDay: policy.maxOrdersPerDay,
    dailyLossLimitUsd: policy.dailyLossLimitUsd,
    marketDataFresh: runtime.marketDataFresh ?? true,
    currentSymbolExposureUsd: symbolExposure,
    maxSymbolExposureUsd: policy.maxSymbolExposureUsd,
    currentPortfolioExposureUsd: portfolioExposure,
    maxPortfolioExposureUsd: policy.maxPortfolioExposureUsd,
    ...(proposal.agentId === undefined ? {} : {
      currentAgentExposureUsd: agentExposure, maxAgentExposureUsd: policy.maxAgentExposureUsd,
    }),
    dailyDrawdownPct,
    maxDailyDrawdownPct: policy.maxDailyDrawdownPct,
    ordersInWindow: recentOrders.rows[0]?.count ?? 0,
    maxOrdersInWindow: policy.maxOrdersInWindow,
    executionErrorsInWindow: runtime.executionErrorsInWindow ?? 0,
    maxExecutionErrorsInWindow: policy.maxExecutionErrorsInWindow,
    activeBreakers: activeBreakers.rows.map(row => row.breaker),
  };

  const decision = evaluatePaperOrder(proposal, context);
  const reasons: RiskReason[] = [...decision.reasons];
  const notional = proposal.quantity * proposal.limitPrice;
  if (agentRiskBudgetUsd !== undefined && Number.isFinite(notional) && notional > agentRiskBudgetUsd
    && !reasons.includes('ORDER_NOTIONAL_LIMIT')) {
    reasons.push('ORDER_NOTIONAL_LIMIT');
  }
  return { approved: reasons.length === 0, reasons, checkedAt: decision.checkedAt };
}

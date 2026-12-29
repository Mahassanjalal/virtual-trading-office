import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PersistenceService } from '../persistence/persistence.service';
import {
  defaultRiskPolicy, type AccountRiskPolicy, type AccountRiskPolicyInput,
} from './risk-policy';

interface PolicyRow {
  account_id: string; max_order_notional_usd: string; max_orders_per_day: number; daily_loss_limit_usd: string;
  max_symbol_exposure_usd: string; max_portfolio_exposure_usd: string; max_agent_exposure_usd: string;
  max_daily_drawdown_pct: string; max_orders_in_window: number; order_rate_window_ms: number;
  max_execution_errors_in_window: number; execution_error_window_ms: number;
  version: string; updated_by_user_id: string | null; updated_at: Date | string;
}

const POLICY_COLUMNS = `account_id,max_order_notional_usd::text,max_orders_per_day,daily_loss_limit_usd::text,
  max_symbol_exposure_usd::text,max_portfolio_exposure_usd::text,max_agent_exposure_usd::text,
  max_daily_drawdown_pct::text,max_orders_in_window,order_rate_window_ms,
  max_execution_errors_in_window,execution_error_window_ms,version::text,updated_by_user_id,updated_at`;

function mapPolicy(row: PolicyRow): AccountRiskPolicy {
  return {
    accountId: row.account_id,
    maxOrderNotionalUsd: Number(row.max_order_notional_usd),
    maxOrdersPerDay: row.max_orders_per_day,
    dailyLossLimitUsd: Number(row.daily_loss_limit_usd),
    maxSymbolExposureUsd: Number(row.max_symbol_exposure_usd),
    maxPortfolioExposureUsd: Number(row.max_portfolio_exposure_usd),
    maxAgentExposureUsd: Number(row.max_agent_exposure_usd),
    maxDailyDrawdownPct: Number(row.max_daily_drawdown_pct),
    maxOrdersInWindow: row.max_orders_in_window,
    orderRateWindowMs: row.order_rate_window_ms,
    maxExecutionErrorsInWindow: row.max_execution_errors_in_window,
    executionErrorWindowMs: row.execution_error_window_ms,
    version: Number(row.version),
    ...(row.updated_by_user_id ? { updatedByUserId: row.updated_by_user_id } : {}),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

@Injectable()
export class RiskRepository {
  constructor(private readonly persistence: PersistenceService) {}

  isEnabled(): boolean { return this.persistence.isEnabled(); }

  /**
   * Loads the policy inside an existing transaction. Order and fill transactions
   * call this after locking the account row so every risk check uses the current
   * persisted policy. Missing rows fall back to the domain defaults.
   */
  async loadWithClient(client: PoolClient, accountId: string): Promise<AccountRiskPolicy> {
    const result = await client.query<PolicyRow>(
      `SELECT ${POLICY_COLUMNS} FROM vto_account_risk_policies WHERE account_id=$1`, [accountId],
    );
    return result.rows[0] ? mapPolicy(result.rows[0]) : defaultRiskPolicy(accountId);
  }

  async get(accountId: string): Promise<AccountRiskPolicy> {
    return this.persistence.transaction(client => this.loadWithClient(client, accountId));
  }

  async update(
    accountId: string, values: AccountRiskPolicyInput, actorUserId?: string,
  ): Promise<AccountRiskPolicy> {
    return this.persistence.transaction(async client => {
      // Lock the same account balance row that order and fill transactions lock, so
      // policy updates serialize with in-flight risk evaluation.
      const account = await client.query('SELECT account_id FROM vto_account_balances WHERE account_id=$1 FOR UPDATE', [accountId]);
      if (!account.rowCount) throw new Error('Paper account does not exist.');
      const result = await client.query<PolicyRow>(
        `INSERT INTO vto_account_risk_policies(account_id,max_order_notional_usd,max_orders_per_day,daily_loss_limit_usd,
           max_symbol_exposure_usd,max_portfolio_exposure_usd,max_agent_exposure_usd,max_daily_drawdown_pct,
           max_orders_in_window,order_rate_window_ms,max_execution_errors_in_window,execution_error_window_ms,
           updated_by_user_id,version,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,NOW())
         ON CONFLICT(account_id) DO UPDATE SET
           max_order_notional_usd=EXCLUDED.max_order_notional_usd,
           max_orders_per_day=EXCLUDED.max_orders_per_day,
           daily_loss_limit_usd=EXCLUDED.daily_loss_limit_usd,
           max_symbol_exposure_usd=EXCLUDED.max_symbol_exposure_usd,
           max_portfolio_exposure_usd=EXCLUDED.max_portfolio_exposure_usd,
           max_agent_exposure_usd=EXCLUDED.max_agent_exposure_usd,
           max_daily_drawdown_pct=EXCLUDED.max_daily_drawdown_pct,
           max_orders_in_window=EXCLUDED.max_orders_in_window,
           order_rate_window_ms=EXCLUDED.order_rate_window_ms,
           max_execution_errors_in_window=EXCLUDED.max_execution_errors_in_window,
           execution_error_window_ms=EXCLUDED.execution_error_window_ms,
           updated_by_user_id=EXCLUDED.updated_by_user_id,
           version=vto_account_risk_policies.version+1,
           updated_at=NOW()
         RETURNING ${POLICY_COLUMNS}`,
        [accountId, values.maxOrderNotionalUsd, values.maxOrdersPerDay, values.dailyLossLimitUsd,
          values.maxSymbolExposureUsd, values.maxPortfolioExposureUsd, values.maxAgentExposureUsd,
          values.maxDailyDrawdownPct, values.maxOrdersInWindow, values.orderRateWindowMs,
          values.maxExecutionErrorsInWindow, values.executionErrorWindowMs, actorUserId ?? null],
      );
      const policy = mapPolicy(result.rows[0]);
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'RISK_POLICY_UPDATED','RISK_POLICY',$2,$4::jsonb)`,
        [randomUUID(), accountId, actorUserId ?? null, JSON.stringify({ version: policy.version, policy: values })],
      );
      return policy;
    });
  }
}

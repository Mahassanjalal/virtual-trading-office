import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PersistenceService } from '../persistence/persistence.service';
import {
  defaultRiskPolicy, type AccountRiskPolicy, type AccountRiskPolicyInput,
} from './risk-policy';

export interface BreakerState {
  breaker: string; active: boolean; reason: string | null;
  trippedAt: string | null; resetAt: string | null; resetByUserId?: string;
}
export interface BreakerHistoryEntry {
  breaker: string; action: 'TRIPPED' | 'RESET'; reason: string | null; actorUserId?: string;
  details?: Record<string, unknown>; createdAt: string;
}
export interface AccountBreakersView {
  breakers: BreakerState[];
  history: BreakerHistoryEntry[];
}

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

  /** Active persisted breakers read inside an existing locked transaction. */
  async loadActiveBreakersWithClient(client: PoolClient, accountId: string): Promise<string[]> {
    const result = await client.query<{ breaker: string }>(
      'SELECT breaker FROM vto_account_breakers WHERE account_id=$1 AND active=TRUE ORDER BY breaker', [accountId],
    );
    return result.rows.map(row => row.breaker);
  }

  async listActiveBreakers(accountId: string): Promise<string[]> {
    return this.persistence.transaction(client => this.loadActiveBreakersWithClient(client, accountId));
  }

  /**
   * Persists breaker trips. Only breakers that were not already active append a
   * history row and audit entry, so repeated rejections do not spam the journal.
   * Returns the newly tripped breaker names.
   */
  async tripWithClient(
    client: PoolClient, accountId: string, breakers: string[],
    context: { reason: string; source?: string; orderId?: string; actorUserId?: string; details?: Record<string, unknown> },
  ): Promise<string[]> {
    const tripped: string[] = [];
    for (const breaker of [...new Set(breakers)]) {
      const upsert = await client.query<{ breaker: string }>(
        `INSERT INTO vto_account_breakers(account_id,breaker,active,reason,tripped_at,tripped_by,reset_at,reset_by_user_id,updated_at)
         VALUES($1,$2,TRUE,$3,NOW(),$4,NULL,NULL,NOW())
         ON CONFLICT(account_id,breaker) DO UPDATE SET
           active=TRUE,reason=EXCLUDED.reason,tripped_at=NOW(),tripped_by=EXCLUDED.tripped_by,
           reset_at=NULL,reset_by_user_id=NULL,updated_at=NOW()
         WHERE vto_account_breakers.active = FALSE
         RETURNING breaker`,
        [accountId, breaker, context.reason.slice(0, 500), context.source ?? 'RISK_ENGINE'],
      );
      if (!upsert.rowCount) continue;
      tripped.push(breaker);
      const details = JSON.stringify({ reason: context.reason, source: context.source ?? 'RISK_ENGINE', ...(context.orderId ? { orderId: context.orderId } : {}), ...(context.details ?? {}) });
      await client.query(
        `INSERT INTO vto_breaker_events(event_id,account_id,breaker,action,reason,actor_user_id,details)
         VALUES($1,$2,$3,'TRIPPED',$4,$5,$6::jsonb)`,
        [randomUUID(), accountId, breaker, context.reason.slice(0, 500), context.actorUserId ?? null, details],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'RISK_BREAKER_TRIPPED','RISK_BREAKER',$4,$5::jsonb)`,
        [randomUUID(), accountId, context.actorUserId ?? null, breaker, details],
      );
    }
    return tripped;
  }

  async trip(
    accountId: string, breakers: string[],
    context: { reason: string; source?: string; orderId?: string; actorUserId?: string; details?: Record<string, unknown> },
  ): Promise<string[]> {
    return this.persistence.transaction(client => this.tripWithClient(client, accountId, breakers, context));
  }

  async listBreakers(accountId: string): Promise<AccountBreakersView> {
    return this.persistence.transaction(async client => {
      const rows = await client.query<{
        breaker: string; active: boolean; reason: string | null; tripped_at: Date | string | null;
        reset_at: Date | string | null; reset_by_user_id: string | null;
      }>(
        'SELECT breaker,active,reason,tripped_at,reset_at,reset_by_user_id FROM vto_account_breakers WHERE account_id=$1 ORDER BY breaker',
        [accountId],
      );
      const events = await client.query<{
        breaker: string; action: 'TRIPPED' | 'RESET'; reason: string | null; actor_user_id: string | null;
        details: Record<string, unknown>; created_at: Date | string;
      }>(
        `SELECT breaker,action,reason,actor_user_id,details,created_at FROM vto_breaker_events
         WHERE account_id=$1 ORDER BY created_at DESC LIMIT 25`, [accountId],
      );
      return {
        breakers: rows.rows.map(row => ({
          breaker: row.breaker, active: row.active, reason: row.reason,
          trippedAt: row.tripped_at ? new Date(row.tripped_at).toISOString() : null,
          resetAt: row.reset_at ? new Date(row.reset_at).toISOString() : null,
          ...(row.reset_by_user_id ? { resetByUserId: row.reset_by_user_id } : {}),
        })),
        history: events.rows.map(row => ({
          breaker: row.breaker, action: row.action, reason: row.reason,
          ...(row.actor_user_id ? { actorUserId: row.actor_user_id } : {}),
          details: row.details ?? {}, createdAt: new Date(row.created_at).toISOString(),
        })),
      };
    });
  }

  async resetBreaker(accountId: string, breaker: string, actorUserId: string): Promise<BreakerState> {
    return this.persistence.transaction(async client => {
      const updated = await client.query<{
        breaker: string; active: boolean; reason: string | null; tripped_at: Date | string | null;
        reset_at: Date | string | null; reset_by_user_id: string | null;
      }>(
        `UPDATE vto_account_breakers SET active=FALSE,reset_at=NOW(),reset_by_user_id=$3,updated_at=NOW()
         WHERE account_id=$1 AND breaker=$2 AND active=TRUE
         RETURNING breaker,active,reason,tripped_at,reset_at,reset_by_user_id`,
        [accountId, breaker, actorUserId],
      );
      const row = updated.rows[0];
      if (!row) throw new Error('Breaker is not active for this account.');
      await client.query(
        `INSERT INTO vto_breaker_events(event_id,account_id,breaker,action,reason,actor_user_id,details)
         VALUES($1,$2,$3,'RESET','Reset by operator',$4,'{}'::jsonb)`,
        [randomUUID(), accountId, breaker, actorUserId],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'RISK_BREAKER_RESET','RISK_BREAKER',$4,$5::jsonb)`,
        [randomUUID(), accountId, actorUserId, breaker, JSON.stringify({ reason: row.reason })],
      );
      return {
        breaker: row.breaker, active: row.active, reason: row.reason,
        trippedAt: row.tripped_at ? new Date(row.tripped_at).toISOString() : null,
        resetAt: row.reset_at ? new Date(row.reset_at).toISOString() : null,
        resetByUserId: row.reset_by_user_id ?? actorUserId,
      };
    });
  }
}

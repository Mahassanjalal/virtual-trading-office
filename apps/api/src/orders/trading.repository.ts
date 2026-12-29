import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { OrderProposal, PaperOrder, RiskDecision, RiskReason, TradingAgent } from '@vto/contracts';
import { reconcilePaperLedger, type ReconciliationReport } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import { RiskRepository } from '../risk/risk.repository';
import { evaluateLockedRisk, LOCKED_BALANCE_COLUMNS, type AutomationToken, type LockedBalance, type RiskRuntimeInputs } from './locked-risk';

interface OrderRow {
  order_id: string; agent_id: string | null; idempotency_key: string; symbol: string; side: 'BUY' | 'SELL';
  quantity: string; limit_price: string; fill_price: string | null; fees_usd: string;
  status: 'PENDING' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'REJECTED'; risk_decision: RiskDecision; created_at: Date | string;
  filled_quantity?: string; average_fill_price?: string | null; order_type?: 'MARKET'|'LIMIT'; time_in_force?: 'IOC'|'GTC'|'FOK';
  notional_usd?: string;
}
const ORDER_SELECT = `order_id,agent_id,idempotency_key,symbol,side,quantity::text,limit_price::text,
  fill_price::text,fees_usd::text,status,risk_decision,created_at,filled_quantity::text,average_fill_price::text,
  order_type,time_in_force,(quantity * COALESCE(fill_price, limit_price))::text AS notional_usd`;

function mapOrder(row: OrderRow): PaperOrder {
  const quantity = Number(row.quantity);
  const fillPrice = row.fill_price === null ? null : Number(row.fill_price);
  const proposal: OrderProposal = {
    ...(row.agent_id ? { agentId: row.agent_id } : {}),
    symbol: row.symbol, side: row.side, quantity,
    limitPrice: Number(row.limit_price),
    idempotencyKey: row.idempotency_key,
    orderType: row.order_type,
    timeInForce: row.time_in_force,
  };
  return {
    id: row.order_id, proposal, status: row.status, mode: 'PAPER', filledQuantity: Number(row.filled_quantity ?? (row.status === 'FILLED' ? quantity : 0)),
    notionalUsd: Number(row.notional_usd ?? (fillPrice === null ? quantity * Number(row.limit_price) : quantity * fillPrice)),
    feesUsd: Number(row.fees_usd), fillPrice, risk: row.risk_decision,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

function addReason(risk: RiskDecision, reason: RiskDecision['reasons'][number]): RiskDecision {
  if (risk.reasons.includes(reason)) return risk;
  return { ...risk, approved: false, reasons: [...risk.reasons, reason] };
}

@Injectable()
export class TradingRepository {
  constructor(private readonly persistence: PersistenceService, private readonly riskPolicies?: RiskRepository) {}

  isEnabled(): boolean { return this.persistence.isEnabled(); }

  /** Policies are mandatory in the running API; the fallback only supports isolated repository tests. */
  private async loadPolicy(client: PoolClient, accountId: string) {
    if (!this.riskPolicies) throw new Error('Risk policy repository is required for transactional risk evaluation.');
    return this.riskPolicies.loadWithClient(client, accountId);
  }

  /**
   * Re-checks that the order's agent still exists, is ACTIVE and watches the order
   * symbol using the locked transaction snapshot. Returns the agent risk budget.
   */
  private async authorizeLockedAgent(
    client: PoolClient, accountId: string, proposal: OrderProposal, fallback?: TradingAgent,
  ): Promise<number | undefined> {
    if (!proposal.agentId) return undefined;
    const result = await client.query<{ status: string; symbol: string; risk_budget_usd: string }>(
      'SELECT status,symbol,risk_budget_usd::text FROM vto_agents WHERE account_id=$1 AND agent_id=$2',
      [accountId, proposal.agentId],
    );
    const row = result.rows[0];
    const status = row?.status ?? fallback?.status;
    const symbol = row?.symbol ?? fallback?.symbol;
    const budget = row ? Number(row.risk_budget_usd) : fallback?.riskBudgetUsd;
    if (status === undefined || symbol === undefined || budget === undefined) {
      throw new Error('Paper agent was not found in this account.');
    }
    if (status !== 'ACTIVE') throw new Error('Orders can only be submitted by an ACTIVE agent');
    if (symbol !== proposal.symbol) throw new Error('Order symbol does not match the agent watch symbol');
    return budget;
  }

  /**
   * Fails closed inside the locked order transaction when the acting member was
   * removed from the account. Revocation takes the membership row lock, so the
   * membership check (FOR SHARE) and revocation serialize.
   */
  private async authorizeLockedMembership(client: PoolClient, accountId: string, actorUserId: string): Promise<boolean> {
    const result = await client.query<{ role: string }>(
      'SELECT role FROM vto_account_memberships WHERE account_id=$1 AND user_id=$2 FOR SHARE',
      [accountId, actorUserId],
    );
    return Boolean(result.rowCount);
  }

  /**
   * Automation orders carry the run generation of their cycle. Stop increments
   * the stored generation under a row lock, so a stop that commits first makes
   * any later automation order or fill fail this check.
   */
  private async lockedAutomationState(client: PoolClient, accountId: string): Promise<{ running: boolean; generation: number } | null> {
    const result = await client.query<{ running: boolean; run_generation: string }>(
      'SELECT running,run_generation::text FROM vto_automation_state WHERE account_id=$1 FOR SHARE', [accountId],
    );
    const row = result.rows[0];
    return row ? { running: row.running, generation: Number(row.run_generation) } : null;
  }

  async reconcileOrderState(accountId = 'default-paper'): Promise<void> {
    if (!this.isEnabled()) return;
    await this.persistence.transaction(async client => {
      // Rebuild aggregate order fill state from the immutable fill ledger on startup.
      // Terminal CANCELLED/REJECTED states are preserved; partially filled cancelled
      // orders retain their executed quantity and weighted average fill price.
      await client.query(
        `WITH fill_totals AS (
           SELECT account_id,order_id,SUM(quantity) AS filled_quantity,
             SUM(quantity*price)/NULLIF(SUM(quantity),0) AS average_fill_price,
             SUM(fee_usd) AS fees_usd
           FROM vto_order_fills WHERE account_id=$1 GROUP BY account_id,order_id
         )
         UPDATE vto_orders o SET
           filled_quantity=f.filled_quantity,
           average_fill_price=f.average_fill_price,
           fill_price=f.average_fill_price,
           fees_usd=f.fees_usd,
           status=CASE
             WHEN o.status IN ('CANCELLED','REJECTED') THEN o.status
             WHEN f.filled_quantity >= o.quantity THEN 'FILLED'
             ELSE 'PARTIALLY_FILLED'
           END,
           updated_at=NOW()
         FROM fill_totals f
         WHERE o.account_id=f.account_id AND o.order_id=f.order_id
           AND o.account_id=$1
           AND (o.filled_quantity IS DISTINCT FROM f.filled_quantity
             OR o.average_fill_price IS DISTINCT FROM f.average_fill_price
             OR o.fees_usd IS DISTINCT FROM f.fees_usd)`,
        [accountId],
      );
    });
  }

  async reconcileAllOrderStates(): Promise<void> {
    if (!this.isEnabled()) return;
    await this.persistence.transaction(async client => {
      await client.query(
        `WITH fill_totals AS (
           SELECT account_id,order_id,SUM(quantity) AS filled_quantity,
             SUM(quantity*price)/NULLIF(SUM(quantity),0) AS average_fill_price,
             SUM(fee_usd) AS fees_usd
           FROM vto_order_fills GROUP BY account_id,order_id
         )
         UPDATE vto_orders o SET
           filled_quantity=f.filled_quantity,
           average_fill_price=f.average_fill_price,
           fill_price=f.average_fill_price,
           fees_usd=f.fees_usd,
           status=CASE
             WHEN o.status IN ('CANCELLED','REJECTED') THEN o.status
             WHEN f.filled_quantity >= o.quantity THEN 'FILLED'
             ELSE 'PARTIALLY_FILLED'
           END,
           updated_at=NOW()
         FROM fill_totals f
         WHERE o.account_id=f.account_id AND o.order_id=f.order_id
           AND (o.filled_quantity IS DISTINCT FROM f.filled_quantity
             OR o.average_fill_price IS DISTINCT FROM f.average_fill_price
             OR o.fees_usd IS DISTINCT FROM f.fees_usd)`,
      );
    });
  }

  /** Independent, read-only reconciliation of normalized orders, fills, ledger, cash and positions. */
  async reconcileAccount(accountId = 'default-paper'): Promise<ReconciliationReport> {
    if (!this.isEnabled()) {
      return { reconciled: true, checkedAt: new Date().toISOString(), issueCount: 0, issues: [] };
    }
    const snapshot = await this.persistence.transaction(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const balance = await client.query<{ starting_cash_usd: string; cash_usd: string }>(
        'SELECT starting_cash_usd::text,cash_usd::text FROM vto_account_balances WHERE account_id=$1', [accountId],
      );
      const orders = await client.query<{ order_id: string; quantity: string; filled_quantity: string | null; fees_usd: string; status: 'PENDING'|'PARTIALLY_FILLED'|'FILLED'|'CANCELLED'|'REJECTED' }>(
        'SELECT order_id,quantity::text,filled_quantity::text,fees_usd::text,status FROM vto_orders WHERE account_id=$1', [accountId],
      );
      const fills = await client.query<{ order_id: string; owner_key: string; symbol: string; side: 'BUY'|'SELL'; quantity: string; price: string; fee_usd: string }>(
        `SELECT f.order_id,COALESCE(o.agent_id,'manual') AS owner_key,o.symbol,o.side,f.quantity::text,f.price::text,f.fee_usd::text
         FROM vto_order_fills f JOIN vto_orders o ON o.account_id=f.account_id AND o.order_id=f.order_id
         WHERE f.account_id=$1`, [accountId],
      );
      const ledger = await client.query<{ cash_delta_usd: string }>(
        'SELECT cash_delta_usd::text FROM vto_ledger_entries WHERE account_id=$1', [accountId],
      );
      const positions = await client.query<{ owner_key: string; symbol: string; quantity: string }>(
        'SELECT owner_key,symbol,quantity::text FROM vto_positions WHERE account_id=$1', [accountId],
      );
      return { balance: balance.rows[0], orders: orders.rows, fills: fills.rows, ledger: ledger.rows, positions: positions.rows };
    });
    if (!snapshot.balance) {
      return {
        reconciled: false, checkedAt: new Date().toISOString(), issueCount: 1,
        issues: [{ code: 'INVALID_FINANCIAL_VALUE', subject: `account:${accountId}`, expected: 'initialized account balance', actual: 'missing' }],
      };
    }
    return reconcilePaperLedger({
      startingCashUsd: Number(snapshot.balance.starting_cash_usd),
      cashUsd: Number(snapshot.balance.cash_usd),
      orders: snapshot.orders.map(row => ({
        id: row.order_id, quantity: Number(row.quantity), filledQuantity: Number(row.filled_quantity ?? 0),
        feesUsd: Number(row.fees_usd), status: row.status,
      })),
      fills: snapshot.fills.map(row => ({
        orderId: row.order_id, ownerKey: row.owner_key, symbol: row.symbol, side: row.side,
        quantity: Number(row.quantity), price: Number(row.price), feeUsd: Number(row.fee_usd),
      })),
      ledgerEntries: snapshot.ledger.map(row => ({ cashDeltaUsd: Number(row.cash_delta_usd) })),
      positions: snapshot.positions.map(row => ({ ownerKey: row.owner_key, symbol: row.symbol, quantity: Number(row.quantity) })),
    });
  }

  async listOrders(limit = 100, accountId = 'default-paper'): Promise<PaperOrder[]> {
    if (!this.isEnabled()) return [];
    const rows = await this.persistence.transaction(async client => {
      const result = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [accountId, Math.max(1, Math.min(limit, 2000))],
      );
      return result.rows;
    });
    return rows.map(mapOrder);
  }

  async submitPaperOrder(input: {
    accountId?: string;
    proposal: OrderProposal;
    /** Legacy pre-check result. The transaction re-evaluates risk from locked state and ignores this value. */
    risk?: RiskDecision;
    fillPrice: number;
    notionalUsd: number;
    feeUsd: number;
    agent?: TradingAgent;
    runtime?: RiskRuntimeInputs;
    /** Authenticated member submitting the order. Checked again under the account lock. */
    actorUserId?: string;
    /** Present for orders submitted by an automation cycle. */
    automation?: AutomationToken;
  }): Promise<{ order: PaperOrder; committed: boolean }> {
    const { proposal, fillPrice, feeUsd, agent, accountId = 'default-paper', runtime, actorUserId, automation } = input;
    return this.persistence.transaction(async client => {
      // Serializes account-level cash, position, policy and idempotency decisions.
      const balance = await client.query<LockedBalance>(
        `SELECT ${LOCKED_BALANCE_COLUMNS} FROM vto_account_balances WHERE account_id = $1 FOR UPDATE`,
        [accountId],
      );
      const accountBalance = balance.rows[0];
      if (!accountBalance) throw new Error('Default paper account is not initialized. Apply database migrations first.');

      const existing = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE account_id = $1 AND idempotency_key = $2`,
        [accountId, proposal.idempotencyKey],
      );
      const existingOrder = existing.rows[0];
      if (existingOrder) return { order: mapOrder(existingOrder), committed: false };

      if (agent) {
        await client.query(
          `INSERT INTO vto_agents(agent_id, account_id, name, symbol, strategy, status, risk_budget_usd)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT(agent_id) DO NOTHING`,
          [agent.id, accountId, agent.name, agent.symbol, agent.strategy, agent.status, agent.riskBudgetUsd],
        );
      }

      const policy = await this.loadPolicy(client, accountId);
      const agentRiskBudgetUsd = await this.authorizeLockedAgent(client, accountId, proposal, agent);
      let finalRisk: RiskDecision = await evaluateLockedRisk(client, {
        accountId, proposal, policy, balance: accountBalance, runtime, agentRiskBudgetUsd,
      });
      if (actorUserId && !(await this.authorizeLockedMembership(client, accountId, actorUserId))) {
        finalRisk = addReason(finalRisk, 'MEMBERSHIP_REVOKED');
      }
      if (automation) {
        const state = await this.lockedAutomationState(client, accountId);
        if (!state || !state.running || state.generation !== automation.runGeneration) {
          finalRisk = addReason(finalRisk, 'AUTOMATION_STOPPED');
        }
      }
      let status: 'FILLED' | 'REJECTED' = finalRisk.approved ? 'FILLED' : 'REJECTED';
      let actualFee = status === 'FILLED' ? feeUsd : 0;
      let actualFillPrice: number | null = status === 'FILLED' ? fillPrice : null;

      if (status === 'FILLED') {
        const currentCash = Number(accountBalance.cash_usd);
        const notional = proposal.quantity * fillPrice;
        if (proposal.side === 'BUY' && notional + feeUsd > currentCash + 1e-9) {
          finalRisk = addReason(finalRisk, 'ORDER_NOTIONAL_LIMIT');
          status = 'REJECTED'; actualFee = 0; actualFillPrice = null;
        }
        if (proposal.side === 'SELL') {
          const ownerKey = proposal.agentId ?? 'manual';
          const position = await client.query<{ quantity: string }>(
            'SELECT quantity::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
            [accountId, ownerKey, proposal.symbol],
          );
          if (!position.rowCount || Number(position.rows[0].quantity) + 1e-10 < proposal.quantity) {
            finalRisk = addReason(finalRisk, 'ORDER_NOTIONAL_LIMIT');
            status = 'REJECTED'; actualFee = 0; actualFillPrice = null;
          }
        }
      }

      const orderId = randomUUID();
      await client.query(
        `INSERT INTO vto_orders(order_id, account_id, agent_id, idempotency_key, symbol, side,
          quantity, limit_price, fill_price, fees_usd, status, mode, risk_decision,
          filled_quantity, average_fill_price, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PAPER',$12,$13,$14,NOW())`,
        [orderId, accountId, proposal.agentId ?? null, proposal.idempotencyKey, proposal.symbol,
          proposal.side, proposal.quantity, proposal.limitPrice, actualFillPrice, actualFee, status,
          JSON.stringify(finalRisk), status === 'FILLED' ? proposal.quantity : 0, actualFillPrice],
      );

      if (status === 'FILLED' && actualFillPrice !== null) {
        const gross = Math.round(proposal.quantity * actualFillPrice * 100) / 100;
        const ownerKey = proposal.agentId ?? 'manual';
        const oldPosition = await client.query<{ quantity: string; average_entry_price: string }>(
          'SELECT quantity::text, average_entry_price::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
          [accountId, ownerKey, proposal.symbol],
        );
        if (proposal.side === 'BUY') {
          const oldQty = oldPosition.rowCount ? Number(oldPosition.rows[0].quantity) : 0;
          const oldAvg = oldPosition.rowCount ? Number(oldPosition.rows[0].average_entry_price) : 0;
          const nextQty = oldQty + proposal.quantity;
          const nextAvg = (oldQty * oldAvg + proposal.quantity * actualFillPrice) / nextQty;
          await client.query(
            `INSERT INTO vto_positions(account_id, agent_id, owner_key, symbol, quantity, average_entry_price, updated_at)
             VALUES($1,$2,$3,$4,$5,$6,NOW())
             ON CONFLICT(account_id, owner_key, symbol) DO UPDATE SET quantity=EXCLUDED.quantity,
               average_entry_price=EXCLUDED.average_entry_price, updated_at=NOW()`,
            [accountId, proposal.agentId ?? null, ownerKey, proposal.symbol, nextQty, nextAvg],
          );
        } else {
          const currentPosition = oldPosition.rows[0];
          if (!currentPosition) throw new Error('Position disappeared during locked paper sell transaction.');
          const oldQty = Number(currentPosition.quantity);
          const remaining = Math.max(0, oldQty - proposal.quantity);
          if (remaining <= 1e-10) {
            await client.query('DELETE FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3', [accountId, ownerKey, proposal.symbol]);
          } else {
            await client.query(
              'UPDATE vto_positions SET quantity=$4, updated_at=NOW() WHERE account_id=$1 AND owner_key=$2 AND symbol=$3',
              [accountId, ownerKey, proposal.symbol, remaining],
            );
          }
          const realized = (actualFillPrice - Number(currentPosition.average_entry_price)) * proposal.quantity - actualFee;
          await client.query(
            'UPDATE vto_account_balances SET realized_pnl_usd=realized_pnl_usd+$2 WHERE account_id=$1',
            [accountId, realized],
          );
        }

        await client.query(
          `INSERT INTO vto_order_fills(fill_id, account_id, order_id, quantity, price, fee_usd, liquidity)
           VALUES($1,$2,$3,$4,$5,$6,'SIMULATED')`,
          [randomUUID(), accountId, orderId, proposal.quantity, actualFillPrice, actualFee],
        );
        await client.query(
          `INSERT INTO vto_ledger_entries(entry_id, account_id, order_id, agent_id, entry_type,
            symbol, quantity, price, cash_delta_usd)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9),($10,$2,$3,$4,'FEE',$6,0,$8,$11)`,
          [randomUUID(), accountId, orderId, proposal.agentId ?? null,
            proposal.side === 'BUY' ? 'BUY_FILL' : 'SELL_FILL', proposal.symbol, proposal.quantity,
            actualFillPrice, proposal.side === 'BUY' ? -gross : gross, randomUUID(), -actualFee],
        );
        await client.query(
          `UPDATE vto_account_balances SET cash_usd=cash_usd+$2, fees_usd=fees_usd+$3,
             orders_today=orders_today+1, version=version+1, updated_at=NOW()
           WHERE account_id=$1`,
          [accountId, proposal.side === 'BUY' ? -gross - actualFee : gross - actualFee, actualFee],
        );
      }

      const result = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE order_id=$1`,
        [orderId],
      );
      const insertedOrder = result.rows[0];
      if (!insertedOrder) throw new Error('Paper order transaction committed without returning its order row.');
      return { order: mapOrder(insertedOrder), committed: true };
    });
  }

  async submitPendingOrder(input: {
    accountId?: string; proposal: OrderProposal; risk?: RiskDecision; agent?: TradingAgent; runtime?: RiskRuntimeInputs;
    actorUserId?: string; automation?: AutomationToken;
  }): Promise<PaperOrder> {
    const { proposal, agent, accountId = 'default-paper', runtime, actorUserId, automation } = input;
    return this.persistence.transaction(async client => {
      const balance = await client.query<LockedBalance>(
        `SELECT ${LOCKED_BALANCE_COLUMNS} FROM vto_account_balances WHERE account_id=$1 FOR UPDATE`,
        [accountId],
      );
      const account = balance.rows[0];
      if (!account) throw new Error('Default paper account is not initialized.');
      const existing = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE account_id=$1 AND idempotency_key=$2`,
        [accountId, proposal.idempotencyKey],
      );
      if (existing.rows[0]) return mapOrder(existing.rows[0]);

      if (agent) await client.query(
        `INSERT INTO vto_agents(agent_id,account_id,name,symbol,strategy,status,risk_budget_usd)
         VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(agent_id) DO NOTHING`,
        [agent.id, accountId, agent.name, agent.symbol, agent.strategy, agent.status, agent.riskBudgetUsd]);

      const policy = await this.loadPolicy(client, accountId);
      const agentRiskBudgetUsd = await this.authorizeLockedAgent(client, accountId, proposal, agent);
      let finalRisk: RiskDecision = await evaluateLockedRisk(client, {
        accountId, proposal, policy, balance: account, runtime, agentRiskBudgetUsd,
      });
      if (actorUserId && !(await this.authorizeLockedMembership(client, accountId, actorUserId))) {
        finalRisk = addReason(finalRisk, 'MEMBERSHIP_REVOKED');
      }
      if (automation) {
        const state = await this.lockedAutomationState(client, accountId);
        if (!state || !state.running || state.generation !== automation.runGeneration) {
          finalRisk = addReason(finalRisk, 'AUTOMATION_STOPPED');
        }
      }

      const reserved = await client.query<{ reserved: string }>(
        `SELECT COALESCE(SUM((quantity-filled_quantity)*limit_price),0)::text AS reserved
         FROM vto_orders WHERE account_id=$1 AND side='BUY' AND status IN ('PENDING','PARTIALLY_FILLED')`,
        [accountId],
      );
      if (proposal.side === 'BUY' && Number(reserved.rows[0].reserved) + proposal.quantity * proposal.limitPrice > Number(account.cash_usd) + 1e-9) {
        finalRisk = addReason(finalRisk, 'ORDER_NOTIONAL_LIMIT');
      }
      if (proposal.side === 'SELL') {
        const owner = proposal.agentId ?? 'manual';
        const position = await client.query<{ quantity: string }>(
          'SELECT quantity::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
          [accountId, owner, proposal.symbol],
        );
        const pending = await client.query<{ quantity: string }>(
          `SELECT COALESCE(SUM(quantity-filled_quantity),0)::text AS quantity FROM vto_orders
           WHERE account_id=$1 AND agent_id IS NOT DISTINCT FROM $2 AND symbol=$3 AND side='SELL'
           AND status IN ('PENDING','PARTIALLY_FILLED')`,
          [accountId, proposal.agentId ?? null, proposal.symbol],
        );
        if (!position.rowCount || Number(position.rows[0].quantity) - Number(pending.rows[0].quantity) < proposal.quantity - 1e-10) {
          finalRisk = addReason(finalRisk, 'ORDER_NOTIONAL_LIMIT');
        }
      }

      const status = finalRisk.approved ? 'PENDING' : 'REJECTED';
      const id = randomUUID();
      await client.query(
        `INSERT INTO vto_orders(order_id,account_id,agent_id,idempotency_key,symbol,side,quantity,limit_price,
          fill_price,fees_usd,status,mode,risk_decision,filled_quantity,average_fill_price,order_type,time_in_force,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULL,0,$9,'PAPER',$10,0,NULL,'LIMIT','GTC',NOW())`,
        [id, accountId, proposal.agentId ?? null, proposal.idempotencyKey, proposal.symbol, proposal.side,
          proposal.quantity, proposal.limitPrice, status, JSON.stringify(finalRisk)],
      );
      await client.query(
        `UPDATE vto_account_balances SET orders_today=orders_today+CASE WHEN $2='PENDING' THEN 1 ELSE 0 END,
          version=version+1,updated_at=NOW() WHERE account_id=$1`,
        [accountId, status],
      );
      const result = await client.query<OrderRow>(`SELECT ${ORDER_SELECT} FROM vto_orders WHERE order_id=$1`, [id]);
      return mapOrder(result.rows[0]);
    });
  }

  async applyPaperFill(
    orderId: string, quantity: number, price: number, feeUsd: number, accountId = 'default-paper', runtime?: RiskRuntimeInputs,
    automation?: AutomationToken,
  ): Promise<PaperOrder> {
    return this.persistence.transaction(async client => {
      const balance = await client.query<LockedBalance>(
        `SELECT ${LOCKED_BALANCE_COLUMNS} FROM vto_account_balances WHERE account_id=$1 FOR UPDATE`, [accountId]);
      const account = balance.rows[0];
      if (!account) throw new Error('Default paper account is not initialized.');
      if (account.kill_switch_active) throw new Error('Account paper kill switch blocks pending-order fills.');
      if (automation) {
        const state = await this.lockedAutomationState(client, accountId);
        if (!state || !state.running || state.generation !== automation.runGeneration) {
          throw new Error('Paper fill blocked: automation runner stopped (AUTOMATION_STOPPED).');
        }
      }
      const found = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE account_id=$1 AND order_id=$2 FOR UPDATE`, [accountId, orderId]);
      const order = found.rows[0];
      if (!order) throw new Error('Paper order not found.');
      if (order.status !== 'PENDING' && order.status !== 'PARTIALLY_FILLED') throw new Error('Only open paper orders can receive fills.');
      const remaining = Number(order.quantity) - Number(order.filled_quantity ?? 0);
      if (!(quantity > 0) || quantity > remaining + 1e-10) throw new Error('Fill quantity exceeds remaining order quantity.');
      if (!(price > 0) || !Number.isFinite(price)) throw new Error('Fill price must be positive.');

      // Re-evaluate the full extended risk context from the locked snapshot. A kill
      // switch flip, policy change or exposure change since order entry can block
      // this fill and leave the order open for the operator or automation.
      const policy = await this.loadPolicy(client, accountId);
      const fillProposal: OrderProposal = {
        ...(order.agent_id ? { agentId: order.agent_id } : {}),
        symbol: order.symbol, side: order.side, quantity, limitPrice: price,
        idempotencyKey: order.idempotency_key, orderType: 'LIMIT', timeInForce: 'GTC',
      };
      // A paused agent blocks new orders, not fills of orders that were already
      // accepted. The persisted agent budget still caps the fill notional.
      let fillAgentBudget: number | undefined;
      if (order.agent_id) {
        const agentRow = await client.query<{ risk_budget_usd: string }>(
          'SELECT risk_budget_usd::text FROM vto_agents WHERE account_id=$1 AND agent_id=$2', [accountId, order.agent_id]);
        fillAgentBudget = agentRow.rows[0] ? Number(agentRow.rows[0].risk_budget_usd) : 0;
      }
      const decision = await evaluateLockedRisk(client, {
        accountId, proposal: fillProposal, policy, balance: account, runtime, agentRiskBudgetUsd: fillAgentBudget,
      });
      if (!decision.approved) {
        throw new Error(`Paper fill blocked by risk checks: ${decision.reasons.join(', ')}`);
      }

      const gross = Math.round(quantity * price * 100) / 100;
      if (order.side === 'BUY' && gross + feeUsd > Number(account.cash_usd) + 1e-9) throw new Error('Insufficient paper cash for this fill.');
      const owner = order.agent_id ?? 'manual';
      const oldPosition = await client.query<{ quantity: string; average_entry_price: string }>(
        'SELECT quantity::text,average_entry_price::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
        [accountId, owner, order.symbol]);
      if (order.side === 'SELL' && (!oldPosition.rowCount || Number(oldPosition.rows[0].quantity) + 1e-10 < quantity)) {
        throw new Error('Insufficient paper position for this fill.');
      }
      if (order.side === 'BUY') {
        const oldQty = oldPosition.rowCount ? Number(oldPosition.rows[0].quantity) : 0;
        const oldAvg = oldPosition.rowCount ? Number(oldPosition.rows[0].average_entry_price) : 0;
        const nextQty = oldQty + quantity;
        await client.query(
          `INSERT INTO vto_positions(account_id,agent_id,owner_key,symbol,quantity,average_entry_price,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,NOW()) ON CONFLICT(account_id,owner_key,symbol) DO UPDATE SET
           quantity=EXCLUDED.quantity,average_entry_price=EXCLUDED.average_entry_price,updated_at=NOW()`,
          [accountId, order.agent_id, owner, order.symbol, nextQty, (oldQty * oldAvg + quantity * price) / nextQty]);
      } else {
        const current = Number(oldPosition.rows[0].quantity), remainingPosition = current - quantity;
        if (remainingPosition <= 1e-10) await client.query(
          'DELETE FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3', [accountId, owner, order.symbol]);
        else await client.query(
          'UPDATE vto_positions SET quantity=$4,updated_at=NOW() WHERE account_id=$1 AND owner_key=$2 AND symbol=$3',
          [accountId, owner, order.symbol, remainingPosition]);
        const realized = (price - Number(oldPosition.rows[0].average_entry_price)) * quantity - feeUsd;
        await client.query('UPDATE vto_account_balances SET realized_pnl_usd=realized_pnl_usd+$2 WHERE account_id=$1', [accountId, realized]);
      }
      await client.query(
        `INSERT INTO vto_order_fills(fill_id,account_id,order_id,quantity,price,fee_usd,liquidity)
         VALUES($1,$2,$3,$4,$5,$6,'SIMULATED')`, [randomUUID(), accountId, orderId, quantity, price, feeUsd]);
      await client.query(
        `INSERT INTO vto_ledger_entries(entry_id,account_id,order_id,agent_id,entry_type,symbol,quantity,price,cash_delta_usd)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9),($10,$2,$3,$4,'FEE',$6,0,$8,$11)`,
        [randomUUID(), accountId, orderId, order.agent_id, order.side === 'BUY' ? 'BUY_FILL' : 'SELL_FILL',
          order.symbol, quantity, price, order.side === 'BUY' ? -gross : gross, randomUUID(), -feeUsd]);
      const priorQty = Number(order.filled_quantity ?? 0), nextQty = priorQty + quantity;
      const oldAvgFill = Number(order.average_fill_price ?? order.fill_price ?? 0);
      const avg = (priorQty * oldAvgFill + quantity * price) / nextQty;
      const status = nextQty >= Number(order.quantity) - 1e-10 ? 'FILLED' : 'PARTIALLY_FILLED';
      await client.query(
        `UPDATE vto_orders SET filled_quantity=$3,average_fill_price=$4,fill_price=$4,
          fees_usd=fees_usd+$5,status=$6,risk_decision=$7::jsonb,updated_at=NOW() WHERE account_id=$1 AND order_id=$2`,
        [accountId, orderId, nextQty, avg, feeUsd, status, JSON.stringify(decision)]);
      await client.query(
        `UPDATE vto_account_balances SET cash_usd=cash_usd+$2,fees_usd=fees_usd+$3,
          version=version+1,updated_at=NOW() WHERE account_id=$1`,
        [accountId, order.side === 'BUY' ? -gross - feeUsd : gross - feeUsd, feeUsd]);
      const result = await client.query<OrderRow>(
        `SELECT ${ORDER_SELECT} FROM vto_orders WHERE account_id=$1 AND order_id=$2`, [accountId, orderId]);
      return mapOrder(result.rows[0]);
    });
  }

  async cancelOpenOrder(orderId: string, reason = 'Cancelled by operator', accountId = 'default-paper'): Promise<PaperOrder> {
    return this.persistence.transaction(async client => {
      await client.query('SELECT account_id FROM vto_account_balances WHERE account_id=$1 FOR UPDATE', [accountId]);
      const result = await client.query<OrderRow>(
        `UPDATE vto_orders SET status='CANCELLED',cancelled_at=NOW(),cancellation_reason=$3,updated_at=NOW()
         WHERE account_id=$1 AND order_id=$2 AND status IN ('PENDING','PARTIALLY_FILLED')
         RETURNING ${ORDER_SELECT}`,
        [accountId, orderId, reason.slice(0, 250)]);
      if (!result.rowCount) throw new Error('Order not found or is no longer open.');
      return mapOrder(result.rows[0]);
    });
  }
}

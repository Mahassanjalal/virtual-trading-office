import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OrderProposal, PaperOrder, RiskDecision, TradingAgent } from '@vto/contracts';
import { PersistenceService } from '../persistence/persistence.service';

const ACCOUNT_ID = 'default-paper';
interface OrderRow {
  order_id: string; agent_id: string | null; idempotency_key: string; symbol: string; side: 'BUY' | 'SELL';
  quantity: string; limit_price: string; fill_price: string | null; fees_usd: string;
  status: 'FILLED' | 'REJECTED'; risk_decision: RiskDecision; created_at: Date | string;
  notional_usd?: string;
}
function mapOrder(row: OrderRow): PaperOrder {
  const quantity = Number(row.quantity);
  const fillPrice = row.fill_price === null ? null : Number(row.fill_price);
  const proposal: OrderProposal = {
    ...(row.agent_id ? { agentId: row.agent_id } : {}),
    symbol: row.symbol, side: row.side, quantity,
    limitPrice: Number(row.limit_price),
    idempotencyKey: row.idempotency_key,
  };
  return {
    id: row.order_id, proposal, status: row.status, mode: 'PAPER',
    notionalUsd: Number(row.notional_usd ?? (fillPrice === null ? quantity * Number(row.limit_price) : quantity * fillPrice)),
    feesUsd: Number(row.fees_usd), fillPrice, risk: row.risk_decision,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

@Injectable()
export class TradingRepository {
  constructor(private readonly persistence: PersistenceService) {}

  isEnabled(): boolean { return this.persistence.isEnabled(); }

  async listOrders(limit = 100): Promise<PaperOrder[]> {
    if (!this.isEnabled()) return [];
    const rows = await this.persistence.transaction(async client => {
      const result = await client.query<OrderRow>(
        `SELECT order_id, agent_id, idempotency_key, symbol, side, quantity::text, limit_price::text,
          fill_price::text, fees_usd::text, status, risk_decision, created_at,
          (quantity * COALESCE(fill_price, limit_price))::text AS notional_usd
         FROM vto_orders WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [ACCOUNT_ID, Math.max(1, Math.min(limit, 2000))],
      );
      return result.rows;
    });
    return rows.map(mapOrder);
  }

  async submitPaperOrder(input: {
    proposal: OrderProposal;
    risk: RiskDecision;
    fillPrice: number;
    notionalUsd: number;
    feeUsd: number;
    agent?: TradingAgent;
  }): Promise<{ order: PaperOrder; committed: boolean }> {
    const { proposal, risk, fillPrice, notionalUsd, feeUsd, agent } = input;
    return this.persistence.transaction(async client => {
      // Serializes account-level cash, position and idempotency decisions.
      const balance = await client.query<{ cash_usd: string; realized_pnl_usd: string; fees_usd: string; orders_today: number; kill_switch_active: boolean }>(
        'SELECT cash_usd::text, realized_pnl_usd::text, fees_usd::text, orders_today, kill_switch_active FROM vto_account_balances WHERE account_id = $1 FOR UPDATE',
        [ACCOUNT_ID],
      );
      const accountBalance = balance.rows[0];
      if (!accountBalance) throw new Error('Default paper account is not initialized. Apply database migrations first.');

      const existing = await client.query<OrderRow>(
        `SELECT order_id, agent_id, idempotency_key, symbol, side, quantity::text, limit_price::text,
          fill_price::text, fees_usd::text, status, risk_decision, created_at,
          (quantity * COALESCE(fill_price, limit_price))::text AS notional_usd
         FROM vto_orders WHERE account_id = $1 AND idempotency_key = $2`,
        [ACCOUNT_ID, proposal.idempotencyKey],
      );
      const existingOrder = existing.rows[0];
      if (existingOrder) return { order: mapOrder(existingOrder), committed: false };

      if (agent) {
        await client.query(
          `INSERT INTO vto_agents(agent_id, account_id, name, symbol, strategy, status, risk_budget_usd)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT(agent_id) DO NOTHING`,
          [agent.id, ACCOUNT_ID, agent.name, agent.symbol, agent.strategy, agent.status, agent.riskBudgetUsd],
        );
      }

      const orderId = randomUUID();
      let finalRisk = accountBalance.kill_switch_active && risk.approved
        ? { ...risk, approved: false, reasons: [...risk.reasons, 'KILL_SWITCH_ACTIVE' as const] }
        : risk;
      let status: 'FILLED' | 'REJECTED' = finalRisk.approved ? 'FILLED' : 'REJECTED';
      let actualFee = status === 'FILLED' ? feeUsd : 0;
      let actualFillPrice: number | null = status === 'FILLED' ? fillPrice : null;

      if (status === 'FILLED') {
        const currentCash = Number(accountBalance.cash_usd);
        if (proposal.side === 'BUY' && notionalUsd + feeUsd > currentCash) {
          finalRisk = { ...risk, approved: false, reasons: [...risk.reasons, 'ORDER_NOTIONAL_LIMIT'] };
          status = 'REJECTED'; actualFee = 0; actualFillPrice = null;
        }
        if (proposal.side === 'SELL') {
          const ownerKey = proposal.agentId ?? 'manual';
          const position = await client.query<{ quantity: string }>(
            'SELECT quantity::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
            [ACCOUNT_ID, ownerKey, proposal.symbol],
          );
          if (!position.rowCount || Number(position.rows[0].quantity) + 1e-10 < proposal.quantity) {
            finalRisk = { ...risk, approved: false, reasons: [...risk.reasons, 'ORDER_NOTIONAL_LIMIT'] };
            status = 'REJECTED'; actualFee = 0; actualFillPrice = null;
          }
        }
      }

      await client.query(
        `INSERT INTO vto_orders(order_id, account_id, agent_id, idempotency_key, symbol, side,
          quantity, limit_price, fill_price, fees_usd, status, mode, risk_decision,
          filled_quantity, average_fill_price, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PAPER',$12,$13,$14,NOW())`,
        [orderId, ACCOUNT_ID, proposal.agentId ?? null, proposal.idempotencyKey, proposal.symbol,
          proposal.side, proposal.quantity, proposal.limitPrice, actualFillPrice, actualFee, status,
          JSON.stringify(finalRisk), status === 'FILLED' ? proposal.quantity : 0, actualFillPrice],
      );

      if (status === 'FILLED' && actualFillPrice !== null) {
        const gross = Math.round(proposal.quantity * actualFillPrice * 100) / 100;
        const ownerKey = proposal.agentId ?? 'manual';
        const oldPosition = await client.query<{ quantity: string; average_entry_price: string }>(
          'SELECT quantity::text, average_entry_price::text FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3 FOR UPDATE',
          [ACCOUNT_ID, ownerKey, proposal.symbol],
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
            [ACCOUNT_ID, proposal.agentId ?? null, ownerKey, proposal.symbol, nextQty, nextAvg],
          );
        } else {
          const currentPosition = oldPosition.rows[0];
          if (!currentPosition) throw new Error('Position disappeared during locked paper sell transaction.');
          const oldQty = Number(currentPosition.quantity);
          const remaining = Math.max(0, oldQty - proposal.quantity);
          if (remaining <= 1e-10) {
            await client.query('DELETE FROM vto_positions WHERE account_id=$1 AND owner_key=$2 AND symbol=$3', [ACCOUNT_ID, ownerKey, proposal.symbol]);
          } else {
            await client.query(
              'UPDATE vto_positions SET quantity=$4, updated_at=NOW() WHERE account_id=$1 AND owner_key=$2 AND symbol=$3',
              [ACCOUNT_ID, ownerKey, proposal.symbol, remaining],
            );
          }
          const realized = (actualFillPrice - Number(oldPosition.rows[0].average_entry_price)) * proposal.quantity - actualFee;
          await client.query(
            'UPDATE vto_account_balances SET realized_pnl_usd=realized_pnl_usd+$2 WHERE account_id=$1',
            [ACCOUNT_ID, realized],
          );
        }

        await client.query(
          `INSERT INTO vto_order_fills(fill_id, account_id, order_id, quantity, price, fee_usd, liquidity)
           VALUES($1,$2,$3,$4,$5,$6,'SIMULATED')`,
          [randomUUID(), ACCOUNT_ID, orderId, proposal.quantity, actualFillPrice, actualFee],
        );
        await client.query(
          `INSERT INTO vto_ledger_entries(entry_id, account_id, order_id, agent_id, entry_type,
            symbol, quantity, price, cash_delta_usd)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9),($10,$2,$3,$4,'FEE',$6,0,$8,$11)`,
          [randomUUID(), ACCOUNT_ID, orderId, proposal.agentId ?? null,
            proposal.side === 'BUY' ? 'BUY_FILL' : 'SELL_FILL', proposal.symbol, proposal.quantity,
            actualFillPrice, proposal.side === 'BUY' ? -gross : gross, randomUUID(), -actualFee],
        );
        await client.query(
          `UPDATE vto_account_balances SET cash_usd=cash_usd+$2, fees_usd=fees_usd+$3,
             orders_today=orders_today+1, version=version+1, updated_at=NOW()
           WHERE account_id=$1`,
          [ACCOUNT_ID, proposal.side === 'BUY' ? -gross - actualFee : gross - actualFee, actualFee],
        );
      }

      const result = await client.query<OrderRow>(
        `SELECT order_id, agent_id, idempotency_key, symbol, side, quantity::text, limit_price::text,
          fill_price::text, fees_usd::text, status, risk_decision, created_at,
          (quantity * COALESCE(fill_price, limit_price))::text AS notional_usd
         FROM vto_orders WHERE order_id=$1`,
        [orderId],
      );
      const insertedOrder = result.rows[0];
      if (!insertedOrder) throw new Error('Paper order transaction committed without returning its order row.');
      return { order: mapOrder(insertedOrder), committed: true };
    });
  }
}

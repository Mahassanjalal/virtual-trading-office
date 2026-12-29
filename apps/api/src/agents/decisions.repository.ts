import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';

export type AgentDecisionAction = 'BUY' | 'SELL' | 'SKIPPED';

export interface AgentDecisionRecordInput {
  accountId: string;
  agentId: string;
  cycleId: string;
  symbol: string;
  strategy: string;
  configVersion: number;
  action: AgentDecisionAction;
  reason: string;
  riskApproved?: boolean;
  riskReasons?: string[];
  orderId?: string;
  orderStatus?: string;
  detail?: Record<string, unknown>;
}

export interface AgentDecision {
  decisionId: string;
  agentId: string;
  cycleId: string;
  symbol: string;
  strategy: string;
  configVersion: number;
  action: AgentDecisionAction;
  reason: string;
  riskApproved: boolean | null;
  riskReasons: string[];
  orderId?: string;
  orderStatus?: string;
  detail: Record<string, unknown>;
  decidedAt: string;
}

interface DecisionRow {
  decision_id: string; agent_id: string; cycle_id: string; symbol: string; strategy: string;
  config_version: number; action: AgentDecisionAction; reason: string; risk_approved: boolean | null;
  risk_reasons: string[]; order_id: string | null; order_status: string | null;
  detail: Record<string, unknown>; decided_at: Date | string;
}

function mapDecision(row: DecisionRow): AgentDecision {
  return {
    decisionId: row.decision_id, agentId: row.agent_id, cycleId: row.cycle_id, symbol: row.symbol,
    strategy: row.strategy, configVersion: row.config_version, action: row.action, reason: row.reason,
    riskApproved: row.risk_approved, riskReasons: row.risk_reasons ?? [],
    ...(row.order_id ? { orderId: row.order_id } : {}),
    ...(row.order_status ? { orderStatus: row.order_status } : {}),
    detail: row.detail ?? {}, decidedAt: new Date(row.decided_at).toISOString(),
  };
}

const DECISION_COLUMNS = `decision_id,agent_id,cycle_id,symbol,strategy,config_version,action,reason,
  risk_approved,risk_reasons,order_id,order_status,detail,decided_at`;

/** Append-only decision traces for paper agents. Read-only for every authenticated role. */
@Injectable()
export class AgentDecisionsRepository {
  constructor(private readonly persistence: PersistenceService) {}

  isEnabled(): boolean { return this.persistence.isEnabled(); }

  async record(input: AgentDecisionRecordInput): Promise<void> {
    if (!this.persistence.isEnabled()) return;
    await this.persistence.transaction(client => client.query(
      `INSERT INTO vto_agent_decisions(decision_id,account_id,agent_id,cycle_id,symbol,strategy,config_version,
         action,reason,risk_approved,risk_reasons,order_id,order_status,detail,decided_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14::jsonb,NOW())`,
      [randomUUID(), input.accountId, input.agentId, input.cycleId, input.symbol, input.strategy,
        input.configVersion, input.action, input.reason.slice(0, 1000),
        input.riskApproved ?? null, JSON.stringify(input.riskReasons ?? []),
        input.orderId ?? null, input.orderStatus ?? null, JSON.stringify(input.detail ?? {})],
    ));
  }

  async list(accountId: string, agentId: string, limit = 30): Promise<AgentDecision[]> {
    if (!this.persistence.isEnabled()) return [];
    const bounded = Math.max(1, Math.min(Math.floor(limit) || 30, 200));
    const result = await this.persistence.transaction(client => client.query<DecisionRow>(
      `SELECT ${DECISION_COLUMNS} FROM vto_agent_decisions
       WHERE account_id=$1 AND agent_id=$2 ORDER BY decided_at DESC, decision_id DESC LIMIT $3`,
      [accountId, agentId, bounded],
    ));
    return result.rows.map(mapDecision);
  }
}

import { Injectable } from '@nestjs/common';
import { PersistenceService } from '../persistence/persistence.service';
import type { AgentStatus, TradingAgent } from '@vto/contracts';

interface AgentRow {
  agent_id: string; name: string; symbol: string; strategy: string; status: AgentStatus;
  risk_budget_usd: string; strategy_parameters: Record<string,number> | null;
  strategy_config_version: number; created_at: Date | string; updated_at: Date | string;
}

@Injectable()
export class AgentsRepository {
  constructor(private readonly persistence: PersistenceService) {}

  isEnabled(): boolean { return this.persistence.isEnabled(); }

  async list(accountId: string): Promise<TradingAgent[]> {
    const result = await this.persistence.transaction(client => client.query<AgentRow>(
      `SELECT agent_id,name,symbol,strategy,status,risk_budget_usd::text,strategy_parameters,strategy_config_version,created_at,updated_at
       FROM vto_agents WHERE account_id=$1 ORDER BY created_at,agent_id`, [accountId],
    ));
    return result.rows.map(mapAgent);
  }

  async get(accountId: string, agentId: string): Promise<TradingAgent | null> {
    const result = await this.persistence.transaction(client => client.query<AgentRow>(
      `SELECT agent_id,name,symbol,strategy,status,risk_budget_usd::text,strategy_parameters,strategy_config_version,created_at,updated_at
       FROM vto_agents WHERE account_id=$1 AND agent_id=$2`, [accountId,agentId],
    ));
    return result.rows[0] ? mapAgent(result.rows[0]) : null;
  }

  async create(accountId: string, agent: TradingAgent): Promise<TradingAgent> {
    await this.persistence.transaction(client => client.query(
      `INSERT INTO vto_agents(agent_id,account_id,name,symbol,strategy,status,risk_budget_usd,strategy_parameters,strategy_config_version,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)`,
      [agent.id,accountId,agent.name,agent.symbol,agent.strategy,agent.status,agent.riskBudgetUsd,JSON.stringify(agent.strategyParameters),agent.strategyConfigVersion,agent.createdAt,agent.updatedAt],
    ));
    return agent;
  }

  async setStatus(accountId: string, agentId: string, status: AgentStatus): Promise<TradingAgent | null> {
    const result = await this.persistence.transaction(client => client.query<AgentRow>(
      `UPDATE vto_agents SET status=$3,updated_at=NOW()
       WHERE account_id=$1 AND agent_id=$2
       RETURNING agent_id,name,symbol,strategy,status,risk_budget_usd::text,strategy_parameters,strategy_config_version,created_at,updated_at`,
      [accountId,agentId,status],
    ));
    return result.rows[0] ? mapAgent(result.rows[0]) : null;
  }

  async seedDefault(accountId: string, agents: TradingAgent[]): Promise<void> {
    await this.persistence.transaction(async client => {
      const existing = await client.query('SELECT 1 FROM vto_agents WHERE account_id=$1 LIMIT 1',[accountId]);
      if (existing.rowCount) return;
      for (const agent of agents) {
        await client.query(
          `INSERT INTO vto_agents(agent_id,account_id,name,symbol,strategy,status,risk_budget_usd,strategy_parameters,strategy_config_version,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11) ON CONFLICT(agent_id) DO NOTHING`,
          [agent.id,accountId,agent.name,agent.symbol,agent.strategy,agent.status,agent.riskBudgetUsd,JSON.stringify(agent.strategyParameters),agent.strategyConfigVersion,agent.createdAt,agent.updatedAt],
        );
      }
    });
  }
}

function mapAgent(row: AgentRow): TradingAgent {
  return {
    id: row.agent_id, name: row.name, symbol: row.symbol, strategy: row.strategy,
    strategyParameters: row.strategy_parameters ?? {}, strategyConfigVersion: row.strategy_config_version ?? 1,
    status: row.status, riskBudgetUsd: Number(row.risk_budget_usd),
    createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  };
}

import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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

  async updateConfig(accountId: string, agentId: string, strategyParameters: TradingAgent['strategyParameters'], riskBudgetUsd: number, actorUserId: string): Promise<TradingAgent | null> {
    return this.persistence.transaction(async client => {
      const result = await client.query<AgentRow>(
        `UPDATE vto_agents SET strategy_parameters=$3::jsonb,strategy_config_version=strategy_config_version+1,
          risk_budget_usd=$4,updated_at=NOW()
         WHERE account_id=$1 AND agent_id=$2
         RETURNING agent_id,name,symbol,strategy,status,risk_budget_usd::text,strategy_parameters,strategy_config_version,created_at,updated_at`,
        [accountId,agentId,JSON.stringify(strategyParameters),riskBudgetUsd],
      );
      const row = result.rows[0];
      if (!row) return null;
      await client.query(
        `INSERT INTO vto_agent_strategy_versions(account_id,agent_id,config_version,strategy_parameters,risk_budget_usd,changed_by_user_id)
         VALUES($1,$2,$3,$4::jsonb,$5,$6)`,
        [accountId,agentId,row.strategy_config_version,JSON.stringify(strategyParameters),riskBudgetUsd,actorUserId],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'AGENT_STRATEGY_CONFIG_UPDATED','AGENT',$4,$5::jsonb)`,
        [randomUUID(),accountId,actorUserId,agentId,JSON.stringify({configVersion:row.strategy_config_version,strategyParameters,riskBudgetUsd})],
      );
      return mapAgent(row);
    });
  }

  async configHistory(accountId: string, agentId: string): Promise<Array<{configVersion:number;strategyParameters:Record<string,number>;riskBudgetUsd:number;changedByUserId?:string;createdAt:string}>> {
    const result=await this.persistence.transaction(client=>client.query<{
      config_version:number;strategy_parameters:Record<string,number>;risk_budget_usd:string;
      changed_by_user_id:string|null;created_at:Date|string;
    }>(
      `SELECT config_version,strategy_parameters,risk_budget_usd::text,changed_by_user_id,created_at
       FROM vto_agent_strategy_versions WHERE account_id=$1 AND agent_id=$2
       ORDER BY config_version DESC LIMIT 20`,[accountId,agentId],
    ));
    return result.rows.map(row=>({
      configVersion:row.config_version,strategyParameters:row.strategy_parameters??{},
      riskBudgetUsd:Number(row.risk_budget_usd),...(row.changed_by_user_id?{changedByUserId:row.changed_by_user_id}:{}),
      createdAt:new Date(row.created_at).toISOString(),
    }));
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

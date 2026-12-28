import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { CreateStrategyProposalDto } from './research.dto';
import { AgentsService } from '../agents/agents.service';
import type { PoolClient } from 'pg';

interface ProposalDbRow {
  proposal_id:string; strategy_name:string; symbol:string; timeframe:string;
  parameters:Record<string,number|string|boolean>; thesis:string; evidence:string[];
  risk_assessment:Record<string,number|string|boolean>; status:StrategyProposal['status'];
  created_by:string; reviewed_by:string|null; reviewed_at:Date|string|null;
  created_at:Date|string; updated_at:Date|string;
}

export interface StrategyProposal {
  proposalId: string; strategyName: string; symbol: string; timeframe: string;
  parameters: Record<string, number | string | boolean>; thesis: string;
  evidence: string[]; riskAssessment: Record<string, number | string | boolean>;
  status: 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'DEPLOYED' | 'ARCHIVED';
  createdBy: string; reviewedBy?: string; reviewedAt?: string;
  deploymentMode: 'PAPER'; createdAt: string; updatedAt: string;
}

@Injectable()
export class ResearchService {
  constructor(private readonly persistence: PersistenceService, private readonly agents: AgentsService) {}

  private ensureDatabase(): void {
    if (!this.persistence.isEnabled()) throw new BadRequestException('Research governance requires PostgreSQL-backed proposal and audit storage.');
  }

  async list(user: AuthenticatedUser): Promise<StrategyProposal[]> {
    this.ensureDatabase();
    return this.persistence.transaction(async client => {
      const result = await client.query<ProposalDbRow>(
        `SELECT proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at
         FROM vto_strategy_proposals WHERE account_id=$1 ORDER BY created_at DESC LIMIT 100`,
        [user.accountId],
      );
      return result.rows.map(mapProposal);
    });
  }

  async create(user: AuthenticatedUser, input: CreateStrategyProposalDto): Promise<StrategyProposal> {
    this.ensureDatabase();
    const allowedSymbols = ['BTC/USD','ETH/USD','SOL/USD'];
    if (!allowedSymbols.includes(input.symbol)) throw new BadRequestException('Unsupported paper symbol.');
    // Proposal text and evidence are inert data. They are never interpreted as instructions
    // and this workflow grants no tools, credentials, network access or execution authority.
    const id = randomUUID();
    return this.persistence.transaction(async client => {
      const result = await client.query<any>(
        `INSERT INTO vto_strategy_proposals(proposal_id,account_id,created_by,strategy_name,symbol,timeframe,
          parameters,thesis,evidence,risk_assessment,status,deployment_mode)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10::jsonb,'PROPOSED','PAPER')
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at`,
        [id,user.accountId,user.userId,input.strategyName,input.symbol,input.timeframe,
          JSON.stringify(input.parameters),input.thesis,JSON.stringify(input.evidence??[]),
          JSON.stringify(input.riskAssessment??{})],
      );
      await audit(client,user,'RESEARCH_PROPOSAL_CREATED','STRATEGY_PROPOSAL',id,{status:'PROPOSED'});
      return mapProposal(result.rows[0]);
    });
  }

  async review(user: AuthenticatedUser, proposalId: string, decision: 'APPROVE'|'REJECT', comment?: string): Promise<StrategyProposal> {
    this.ensureDatabase();
    return this.persistence.transaction(async client => {
      const selected = await client.query<any>(
        'SELECT proposal_id,created_by,status FROM vto_strategy_proposals WHERE account_id=$1 AND proposal_id=$2 FOR UPDATE',
        [user.accountId,proposalId],
      );
      const proposal = selected.rows[0];
      if (!proposal) throw new NotFoundException('Strategy proposal not found.');
      if (proposal.status !== 'PROPOSED') throw new ConflictException('Only PROPOSED strategies can be reviewed.');
      if (proposal.created_by === user.userId) throw new BadRequestException('A proposal must be reviewed by a different user.');
      const status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const result = await client.query<any>(
        `UPDATE vto_strategy_proposals SET status=$3,reviewed_by=$4,reviewed_at=NOW(),updated_at=NOW()
         WHERE account_id=$1 AND proposal_id=$2
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at`,
        [user.accountId,proposalId,status,user.userId],
      );
      await audit(client,user,`RESEARCH_PROPOSAL_${status}`,'STRATEGY_PROPOSAL',proposalId,{comment:comment?.slice(0,1000)??null});
      return mapProposal(result.rows[0]);
    });
  }

  async deployPaper(user: AuthenticatedUser, proposalId: string) {
    this.ensureDatabase();
    const deployed = await this.persistence.transaction(async client => {
      const selected = await client.query<any>(
        'SELECT proposal_id,status,reviewed_by,strategy_name,symbol FROM vto_strategy_proposals WHERE account_id=$1 AND proposal_id=$2 FOR UPDATE',
        [user.accountId,proposalId],
      );
      const proposal = selected.rows[0];
      if (!proposal) throw new NotFoundException('Strategy proposal not found.');
      if (proposal.status !== 'APPROVED' || !proposal.reviewed_by) throw new ConflictException('Only independently approved proposals can be deployed.');
      const result = await client.query<any>(
        `UPDATE vto_strategy_proposals SET status='DEPLOYED',deployment_mode='PAPER',updated_at=NOW()
         WHERE account_id=$1 AND proposal_id=$2
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at`,
        [user.accountId,proposalId],
      );
      await audit(client,user,'RESEARCH_PROPOSAL_DEPLOYED_PAPER','STRATEGY_PROPOSAL',proposalId,{mode:'PAPER'});
      return { proposal: mapProposal(result.rows[0]), strategyName: selected.rows[0].strategy_name, symbol: selected.rows[0].symbol };
    });
    const paperAgent = await this.agents.create({ name: deployed.strategyName.slice(0,80), symbol: deployed.symbol, strategy: deployed.strategyName, riskBudgetUsd: 250 }, user.accountId);
    return { ...deployed.proposal, paperAgent, activationRequired: true };
  }
}

function mapProposal(row: ProposalDbRow): StrategyProposal {
  return {
    proposalId: row.proposal_id, strategyName: row.strategy_name, symbol: row.symbol,
    timeframe: row.timeframe, parameters: row.parameters, thesis: row.thesis,
    evidence: row.evidence, riskAssessment: row.risk_assessment, status: row.status,
    createdBy: row.created_by, reviewedBy: row.reviewed_by ?? undefined,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : undefined,
    deploymentMode: 'PAPER', createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
async function audit(client: PoolClient,user: AuthenticatedUser,action:string,type:string,id:string,details:Record<string,unknown>):Promise<void>{
  await client.query(
    `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
     VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [randomUUID(),user.accountId,user.userId,action,type,id,JSON.stringify(details)],
  );
}

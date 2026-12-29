import { BadGatewayException, BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { CreateStrategyProposalDto } from './research.dto';
import type { PoolClient } from 'pg';
import { ResearchGenerationProvider, ResearchProviderError } from './research-generation.provider';
import type { GenerateStrategyProposalDto } from './generate-strategy-proposal.dto';
import { PAPER_STRATEGY_NAMES, runBacktest, validateStrategyParameters } from '@vto/trading-domain';
import { verifyEvidenceUrls, type EvidenceVerification } from './evidence-verifier';

/** Injection token for the evidence URL checker (overridable in tests). */
export const EVIDENCE_VERIFIER = 'VTO_EVIDENCE_VERIFIER';

interface ProposalDbRow {
  proposal_id:string; strategy_name:string; symbol:string; timeframe:string;
  parameters:Record<string,number|string|boolean>; thesis:string; evidence:string[];
  risk_assessment:Record<string,number|string|boolean>; status:StrategyProposal['status'];
  created_by:string; reviewed_by:string|null; reviewed_at:Date|string|null;
  created_at:Date|string; updated_at:Date|string;
  generation_provider?:'openai-compatible'|null; generation_model?:string|null; generation_prompt_version?:string|null;
  generation_input_tokens?:number|null; generation_output_tokens?:number|null; generation_estimated_cost_usd?:string|number|null;
  evidence_verification?: EvidenceVerification[] | null; deploy_validation?: Record<string, unknown> | null;
}

export interface StrategyProposal {
  proposalId: string; strategyName: string; symbol: string; timeframe: string;
  parameters: Record<string, number | string | boolean>; thesis: string;
  evidence: string[]; riskAssessment: Record<string, number | string | boolean>;
  status: 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'DEPLOYED' | 'ARCHIVED';
  createdBy: string; reviewedBy?: string; reviewedAt?: string;
  deploymentMode: 'PAPER'; createdAt: string; updatedAt: string;
  generation?: {provider:'openai-compatible';model:string;promptVersion:string;inputTokens:number;outputTokens:number;estimatedCostUsd:number|null};
  evidenceVerification?: EvidenceVerification[];
  deployValidation?: Record<string, unknown> | null;
}

@Injectable()
export class ResearchService {
  constructor(
    private readonly persistence: PersistenceService, private readonly generation: ResearchGenerationProvider,
    @Optional() @Inject(EVIDENCE_VERIFIER) private readonly evidenceVerifier: (urls: string[]) => Promise<EvidenceVerification[]> = verifyEvidenceUrls,
  ) {}

  private ensureDatabase(): void {
    if (!this.persistence.isEnabled()) throw new BadRequestException('Research governance requires PostgreSQL-backed proposal and audit storage.');
  }

  async list(user: AuthenticatedUser): Promise<StrategyProposal[]> {
    this.ensureDatabase();
    return this.persistence.transaction(async client => {
      const result = await client.query<ProposalDbRow>(
        `SELECT p.proposal_id,p.strategy_name,p.symbol,p.timeframe,p.parameters,p.thesis,p.evidence,p.risk_assessment,p.status,
          p.created_by,p.reviewed_by,p.reviewed_at,p.deployment_mode,p.created_at,p.updated_at,
          p.evidence_verification,p.deploy_validation,
          ai.provider AS generation_provider,ai.model AS generation_model,ai.prompt_version AS generation_prompt_version,
          ai.input_tokens AS generation_input_tokens,ai.output_tokens AS generation_output_tokens,
          ai.estimated_cost_usd AS generation_estimated_cost_usd
         FROM vto_strategy_proposals p
         LEFT JOIN LATERAL (
           SELECT provider,model,prompt_version,input_tokens,output_tokens,estimated_cost_usd
           FROM vto_ai_research_runs WHERE proposal_id=p.proposal_id AND status='SUCCEEDED'
           ORDER BY created_at DESC LIMIT 1
         ) ai ON TRUE
         WHERE p.account_id=$1 ORDER BY p.created_at DESC LIMIT 100`,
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
    const evidenceUrls = input.evidence ?? [];
    const evidenceVerification = await this.evidenceVerifier(evidenceUrls);
    return this.persistence.transaction(async client => {
      const result = await client.query<any>(
        `INSERT INTO vto_strategy_proposals(proposal_id,account_id,created_by,strategy_name,symbol,timeframe,
          parameters,thesis,evidence,evidence_verification,risk_assessment,status,deployment_mode)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10::jsonb,$11::jsonb,'PROPOSED','PAPER')
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,evidence_verification,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at,deploy_validation`,
        [id,user.accountId,user.userId,input.strategyName,input.symbol,input.timeframe,
          JSON.stringify(input.parameters),input.thesis,JSON.stringify(evidenceUrls),
          JSON.stringify(evidenceVerification),JSON.stringify(input.riskAssessment??{})],
      );
      await audit(client,user,'RESEARCH_PROPOSAL_CREATED','STRATEGY_PROPOSAL',id,{
        status:'PROPOSED',evidenceChecked:evidenceVerification.length,
        evidenceVerified:evidenceVerification.filter(item=>item.status==='VERIFIED').length,
      });
      return mapProposal(result.rows[0]);
    });
  }

  /** Re-checks stored evidence URLs and records the result. References stay labelled as checks only. */
  async recheckEvidence(user: AuthenticatedUser, proposalId: string): Promise<StrategyProposal> {
    this.ensureDatabase();
    const selected = await this.persistence.transaction(client => client.query<any>(
      'SELECT evidence FROM vto_strategy_proposals WHERE account_id=$1 AND proposal_id=$2',
      [user.accountId, proposalId],
    ));
    const row = selected.rows[0];
    if (!row) throw new NotFoundException('Strategy proposal not found.');
    const verification = await this.evidenceVerifier((row.evidence ?? []) as string[]);
    return this.persistence.transaction(async client => {
      const updated = await client.query<any>(
        `UPDATE vto_strategy_proposals SET evidence_verification=$3::jsonb,updated_at=NOW()
         WHERE account_id=$1 AND proposal_id=$2
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,evidence_verification,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at,deploy_validation`,
        [user.accountId,proposalId,JSON.stringify(verification)],
      );
      await audit(client,user,'RESEARCH_EVIDENCE_VERIFIED','STRATEGY_PROPOSAL',proposalId,{
        checked:verification.length,verified:verification.filter(item=>item.status==='VERIFIED').length,
      });
      return mapProposal(updated.rows[0]);
    });
  }

  async generate(user: AuthenticatedUser, input: GenerateStrategyProposalDto) {
    this.ensureDatabase();
    const allowedSymbols = ['BTC/USD','ETH/USD','SOL/USD'];
    if (!allowedSymbols.includes(input.symbol)) throw new BadRequestException('Unsupported paper symbol.');
    const runId = randomUUID();
    const model = process.env.VTO_RESEARCH_MODEL ?? 'gpt-4.1-mini';
    const dailyLimit = positiveLimit(process.env.VTO_RESEARCH_MAX_RUNS_PER_ACCOUNT_PER_DAY,20,1000);
    const concurrentLimit = positiveLimit(process.env.VTO_RESEARCH_MAX_CONCURRENT_RUNS_PER_ACCOUNT,2,20);
    await this.persistence.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`vto-ai-research:${user.accountId}`]);
      const usage = await client.query<{ daily_count: string; in_flight_count: string }>(
        `SELECT COUNT(*) FILTER (WHERE created_at >= NOW()-INTERVAL '1 day')::text AS daily_count,
          COUNT(*) FILTER (WHERE status='IN_PROGRESS' AND created_at >= NOW()-INTERVAL '10 minutes')::text AS in_flight_count
         FROM vto_ai_research_runs WHERE account_id=$1`,
        [user.accountId],
      );
      if (Number(usage.rows[0]?.daily_count ?? 0) >= dailyLimit) {
        throw new HttpException('Daily AI research generation limit reached for this account.',HttpStatus.TOO_MANY_REQUESTS);
      }
      if (Number(usage.rows[0]?.in_flight_count ?? 0) >= concurrentLimit) {
        throw new HttpException('Concurrent AI research generation limit reached for this account.',HttpStatus.TOO_MANY_REQUESTS);
      }
      await client.query(
        `INSERT INTO vto_ai_research_runs(run_id,account_id,requested_by,provider,model,prompt_version,status)
         VALUES($1,$2,$3,'openai-compatible',$4,'research-proposal-v1','IN_PROGRESS')`,
        [runId,user.accountId,user.userId,model],
      );
    });
    let generated: Awaited<ReturnType<ResearchGenerationProvider['generate']>>;
    try {
      generated = await this.generation.generate({
        researchBrief: input.researchBrief,
        symbol: input.symbol,
        timeframe: input.timeframe,
        evidenceUrls: input.evidenceUrls ?? [],
      });
    } catch (error) {
      const errorCode = error instanceof ResearchProviderError ? error.code
        : error instanceof HttpException ? `HTTP_${error.getStatus()}` : 'GENERATION_FAILED';
      try {
        await this.persistence.transaction(async client => {
          await client.query(
            `UPDATE vto_ai_research_runs SET status='FAILED',error_code=$3,finished_at=NOW()
             WHERE run_id=$1 AND account_id=$2`,
            [runId,user.accountId,errorCode],
          );
          await audit(client,user,'RESEARCH_GENERATION_FAILED','AI_RESEARCH_RUN',runId,{model,errorCode});
        });
      } catch (auditError) {
        console.error('VTO failed to persist AI research failure audit', auditError);
      }
      if (error instanceof HttpException) throw error;
      throw new BadGatewayException(error instanceof Error ? error.message : 'AI research generation failed.');
    }

    const evidence = generated.draft.evidenceIndices.map(index => (input.evidenceUrls ?? [])[index]);
    const evidenceVerification = await this.evidenceVerifier(evidence);
    const proposalId = randomUUID();
    let created: StrategyProposal;
    try {
        created = await this.persistence.transaction(async client => {
        const result = await client.query<ProposalDbRow>(
          `INSERT INTO vto_strategy_proposals(proposal_id,account_id,created_by,strategy_name,symbol,timeframe,
            parameters,thesis,evidence,evidence_verification,risk_assessment,status,deployment_mode)
           VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10::jsonb,$11::jsonb,'PROPOSED','PAPER')
           RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,evidence_verification,risk_assessment,status,
            created_by,reviewed_by,reviewed_at,created_at,updated_at,deployment_mode,deploy_validation`,
          [proposalId,user.accountId,user.userId,generated.draft.strategyName,input.symbol,input.timeframe,
            JSON.stringify(generated.draft.parameters),generated.draft.thesis,JSON.stringify(evidence),
            JSON.stringify(evidenceVerification),JSON.stringify(generated.draft.riskAssessment)],
        );
        await client.query(
          `UPDATE vto_ai_research_runs SET proposal_id=$3,provider=$4,model=$5,prompt_version=$6,status='SUCCEEDED',
            input_tokens=$7,output_tokens=$8,estimated_cost_usd=$9,finished_at=NOW()
           WHERE run_id=$1 AND account_id=$2`,
          [runId,user.accountId,proposalId,generated.provider,generated.model,generated.promptVersion,
            generated.inputTokens,generated.outputTokens,generated.estimatedCostUsd],
        );
        await audit(client,user,'RESEARCH_PROPOSAL_CREATED_AI','STRATEGY_PROPOSAL',proposalId,{
          runId,model:generated.model,evidenceCount:evidence.length,
          inputTokens:generated.inputTokens,outputTokens:generated.outputTokens,
          estimatedCostUsd:generated.estimatedCostUsd,
        });
        return mapProposal(result.rows[0]);
      });
    } catch (error) {
      try {
        await this.persistence.transaction(async client => {
          await client.query(
            `UPDATE vto_ai_research_runs SET status='FAILED',input_tokens=$3,output_tokens=$4,
              estimated_cost_usd=$5,error_code='PERSISTENCE_FAILED',finished_at=NOW()
             WHERE run_id=$1 AND account_id=$2`,
            [runId,user.accountId,generated.inputTokens,generated.outputTokens,generated.estimatedCostUsd],
          );
          await audit(client,user,'RESEARCH_GENERATION_PERSISTENCE_FAILED','AI_RESEARCH_RUN',runId,{
            model:generated.model,inputTokens:generated.inputTokens,outputTokens:generated.outputTokens,
            estimatedCostUsd:generated.estimatedCostUsd,
          });
        });
      } catch (auditError) {
        console.error('VTO failed to persist AI research usage after proposal transaction failure', auditError);
      }
      throw error;
    }
    return {
      ...created,
      generation: {
        runId,provider:generated.provider,model:generated.model,promptVersion:generated.promptVersion,
        inputTokens:generated.inputTokens,outputTokens:generated.outputTokens,
        estimatedCostUsd:generated.estimatedCostUsd,
      },
      requiresIndependentHumanApproval: true,
      activationRequired: true,
    };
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
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,evidence_verification,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at,deploy_validation`,
        [user.accountId,proposalId,status,user.userId],
      );
      await audit(client,user,`RESEARCH_PROPOSAL_${status}`,'STRATEGY_PROPOSAL',proposalId,{comment:comment?.slice(0,1000)??null});
      return mapProposal(result.rows[0]);
    });
  }

  async deployPaper(user: AuthenticatedUser, proposalId: string) {
    this.ensureDatabase();
    // Proposal state transition and PAUSED agent creation are one DB transaction:
    // a failed agent insert must not leave an irrecoverably DEPLOYED proposal.
    return this.persistence.transaction(async client => {
      const selected = await client.query<any>(
        `SELECT proposal_id,status,reviewed_by,strategy_name,symbol,parameters,risk_assessment,evidence_verification
         FROM vto_strategy_proposals WHERE account_id=$1 AND proposal_id=$2 FOR UPDATE`,
        [user.accountId,proposalId],
      );
      const proposal = selected.rows[0];
      if (!proposal) throw new NotFoundException('Strategy proposal not found.');
      if (proposal.status !== 'APPROVED' || !proposal.reviewed_by) throw new ConflictException('Only independently approved proposals can be deployed.');
      const supportedStrategies: string[] = [...PAPER_STRATEGY_NAMES];
      if (!supportedStrategies.includes(proposal.strategy_name)) throw new ConflictException('Proposal strategy is not implemented by the paper engine. Use one of the supported built-in strategies or revise the proposal.');

      // Parameters must map onto the strategy schema before they can become runtime config.
      let strategyParameters;
      try {
        strategyParameters = validateStrategyParameters(proposal.strategy_name, (proposal.parameters ?? {}) as Record<string, number>);
      } catch (error) {
        throw new ConflictException(`Proposal parameters do not match the ${proposal.strategy_name} schema: ${error instanceof Error ? error.message : 'invalid parameters'}`);
      }
      const riskAssessment = (proposal.risk_assessment ?? {}) as Record<string, unknown>;
      const requestedBudget = riskAssessment.maxRiskBudgetUsd === undefined ? 250 : Number(riskAssessment.maxRiskBudgetUsd);
      if (!Number.isFinite(requestedBudget) || requestedBudget < 1 || requestedBudget > 1000) {
        throw new ConflictException('Proposal risk budget must be between 1 and 1000 USD.');
      }
      // Deterministic validation backtest on a fixed synthetic series. It proves the
      // mapped parameters run through the shared evaluator; it is not a profit forecast
      // and it never reads market history or places orders.
      let validation;
      try {
        const backtest = runBacktest(proposal.strategy_name, validationCandles(), { strategyParameters });
        validation = {
          checkedAt: new Date().toISOString(), candles: backtest.candles, trades: backtest.trades.length,
          totalReturnPct: backtest.totalReturnPct, maxDrawdownPct: backtest.maxDrawdownPct,
          note: 'Deterministic schema/mapping smoke backtest on a fixed synthetic series. Not a forecast.',
        };
      } catch (error) {
        throw new ConflictException(`Proposal parameters failed the validation backtest: ${error instanceof Error ? error.message : 'backtest error'}`);
      }
      const evidenceVerification = (proposal.evidence_verification ?? []) as EvidenceVerification[];
      const verifiedEvidence = evidenceVerification.filter(item => item.status === 'VERIFIED').length;

      const agentId = `agent-${randomUUID()}`;
      const agentName = proposal.strategy_name.slice(0,80);
      const agentResult = await client.query<any>(
        `INSERT INTO vto_agents(agent_id,account_id,name,symbol,strategy,status,risk_budget_usd,strategy_parameters,strategy_config_version,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,'PAUSED',$6,$7::jsonb,1,NOW(),NOW())
         RETURNING agent_id,name,symbol,strategy,strategy_parameters,strategy_config_version,status,risk_budget_usd::text,created_at,updated_at`,
        [agentId,user.accountId,agentName,proposal.symbol,proposal.strategy_name,requestedBudget,JSON.stringify(strategyParameters)],
      );
      await client.query(
        `INSERT INTO vto_agent_strategy_versions(account_id,agent_id,config_version,strategy_parameters,risk_budget_usd,changed_by_user_id)
         VALUES($1,$2,1,$3::jsonb,$4,$5)`,
        [user.accountId,agentId,JSON.stringify(strategyParameters),requestedBudget,user.userId],
      );
      const result = await client.query<any>(
        `UPDATE vto_strategy_proposals SET status='DEPLOYED',deployment_mode='PAPER',deploy_validation=$3::jsonb,updated_at=NOW()
         WHERE account_id=$1 AND proposal_id=$2
         RETURNING proposal_id,strategy_name,symbol,timeframe,parameters,thesis,evidence,evidence_verification,risk_assessment,status,
          created_by,reviewed_by,reviewed_at,deployment_mode,created_at,updated_at,deploy_validation`,
        [user.accountId,proposalId,JSON.stringify({ ...validation, strategyParameters, riskBudgetUsd: requestedBudget, verifiedEvidence })]);
      await audit(client,user,'RESEARCH_PROPOSAL_DEPLOYED_PAPER','STRATEGY_PROPOSAL',proposalId,
        {mode:'PAPER',agentId,agentStatus:'PAUSED',strategyParameters,riskBudgetUsd:requestedBudget,validation,verifiedEvidence});
      const row=agentResult.rows[0];
      const paperAgent={
        id:row.agent_id,name:row.name,symbol:row.symbol,strategy:row.strategy,status:row.status,
        strategyParameters:row.strategy_parameters??strategyParameters,strategyConfigVersion:row.strategy_config_version??1,
        riskBudgetUsd:Number(row.risk_budget_usd),createdAt:new Date(row.created_at).toISOString(),
        updatedAt:new Date(row.updated_at).toISOString(),
      };
      return { ...mapProposal(result.rows[0]),paperAgent,activationRequired:true };
    });
  }
}

function positiveLimit(value: string | undefined, fallback: number, maximum: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : fallback;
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
    ...(row.generation_model ? { generation: {
      provider: 'openai-compatible' as const, model: row.generation_model,
      promptVersion: row.generation_prompt_version ?? 'research-proposal-v1',
      inputTokens: Number(row.generation_input_tokens ?? 0),
      outputTokens: Number(row.generation_output_tokens ?? 0),
      estimatedCostUsd: row.generation_estimated_cost_usd === null || row.generation_estimated_cost_usd === undefined
        ? null : Number(row.generation_estimated_cost_usd),
    } } : {}),
    evidenceVerification: row.evidence_verification ?? [],
    deployValidation: row.deploy_validation ?? null,
  };
}

/** Fixed synthetic candles used only to validate that mapped parameters run in the backtester. */
function validationCandles(): Array<{ timestamp: string; open: number; high: number; low: number; close: number; volume: number }> {
  const start = Date.UTC(2025, 0, 1);
  return Array.from({ length: 90 }, (_, index) => {
    const close = Math.round((100 + index * 0.25 + Math.sin(index / 4) * 1.8) * 100) / 100;
    const open = index === 0 ? 100 : Math.round((100 + (index - 1) * 0.25 + Math.sin((index - 1) / 4) * 1.8) * 100) / 100;
    return {
      timestamp: new Date(start + index * 3_600_000).toISOString(),
      open, close,
      high: Math.round((Math.max(open, close) + 0.4) * 100) / 100,
      low: Math.round((Math.max(0.01, Math.min(open, close) - 0.4)) * 100) / 100,
      volume: 1000,
    };
  });
}
async function audit(client: PoolClient,user: AuthenticatedUser,action:string,type:string,id:string,details:Record<string,unknown>):Promise<void>{
  await client.query(
    `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
     VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [randomUUID(),user.accountId,user.userId,action,type,id,JSON.stringify(details)],
  );
}

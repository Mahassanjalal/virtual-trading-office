import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { ResearchService } from './research.service';
import { PersistenceService } from '../persistence/persistence.service';
import { ResearchGenerationProvider, ResearchProviderError } from './research-generation.provider';
import type { PoolClient } from 'pg';

describe('ResearchService',()=>{
  it('fails closed when durable proposal and audit storage is unavailable',async()=>{
    const persistence={isEnabled:()=>false} as unknown as PersistenceService;
    const service=new ResearchService(persistence, {} as ResearchGenerationProvider);
    await expect(service.list({userId:'u',accountId:'a',email:'e',role:'ADMIN'})).rejects.toThrow(/requires PostgreSQL/);
  });

  it('stores generated proposals as PROPOSED and records model usage for human review',async()=>{
    const statements:string[]=[];
    const query=async(sql:string)=>{
      statements.push(sql);
      if(sql.includes('SELECT COUNT(*) FILTER')) return {rows:[{daily_count:'0',in_flight_count:'0'}]};
      if(sql.includes('INSERT INTO vto_strategy_proposals')) return {rows:[{
        proposal_id:'proposal-1',strategy_name:'Trend following',symbol:'BTC/USD',timeframe:'1h',
        parameters:{lookback:20},thesis:'A testable trend hypothesis requiring independent evaluation.',
        evidence:['https://example.com/source'],evidence_verification:[{url:'https://example.com/source',status:'VERIFIED',httpStatus:200,detail:'stub',checkedAt:new Date().toISOString()}],
        risk_assessment:{maxRiskUsd:100},status:'PROPOSED',deploy_validation:null,
        created_by:'researcher-1',reviewed_by:null,reviewed_at:null,created_at:new Date(),updated_at:new Date(),
      }]};
      return {rows:[]};
    };
    const persistence={
      isEnabled:()=>true,
      transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient),
    } as unknown as PersistenceService;
    const generation={
      generate:async()=>({
        draft:{strategyName:'Trend following',thesis:'A testable trend hypothesis requiring independent evaluation.',
          parameters:{lookback:20},riskAssessment:{maxRiskUsd:100},evidenceIndices:[0]},
        provider:'openai-compatible' as const,model:'gpt-4.1-mini',promptVersion:'research-proposal-v1' as const,
        inputTokens:120,outputTokens:80,estimatedCostUsd:0.0001,
      }),
    } as ResearchGenerationProvider;
    const verifier=async(urls:string[])=>urls.map(url=>({url,status:'VERIFIED' as const,httpStatus:200,detail:'stub',checkedAt:new Date().toISOString()}));
    const service=new ResearchService(persistence,generation,verifier);
    const result=await service.generate(
      {userId:'researcher-1',accountId:'paper-a',email:'researcher@example.com',role:'RESEARCHER'},
      {researchBrief:'Evaluate a cautious trend strategy with conservative risk controls.',
        symbol:'BTC/USD',timeframe:'1h',evidenceUrls:['https://example.com/source']},
    );
    expect(result.status).toBe('PROPOSED');
    expect(result.requiresIndependentHumanApproval).toBe(true);
    expect(result.activationRequired).toBe(true);
    expect(result.generation.inputTokens).toBe(120);
    expect(result.evidenceVerification?.[0]).toMatchObject({ url: 'https://example.com/source', status: 'VERIFIED' });
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_ai_research_runs'))).toBe(true);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_audit_logs'))).toBe(true);
  });

  it('records failed generation attempts without creating a strategy proposal',async()=>{
    const statements:string[]=[];
    const query=async(sql:string)=>{statements.push(sql);if(sql.includes('SELECT COUNT(*) FILTER'))return {rows:[{daily_count:'0',in_flight_count:'0'}]};return {rows:[]};};
    const persistence={
      isEnabled:()=>true,
      transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient),
    } as unknown as PersistenceService;
    const generation={
      generate:async()=>{throw new ResearchProviderError('INVALID_MODEL_JSON','invalid model output');},
    } as unknown as ResearchGenerationProvider;
    const service=new ResearchService(persistence,generation);
    await expect(service.generate(
      {userId:'researcher-1',accountId:'paper-a',email:'researcher@example.com',role:'RESEARCHER'},
      {researchBrief:'Evaluate a cautious trend strategy with conservative risk controls.',
        symbol:'BTC/USD',timeframe:'1h',evidenceUrls:[]},
    )).rejects.toThrow(/invalid model output/);
    expect(statements.some(sql=>sql.includes("'FAILED'"))).toBe(true);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_strategy_proposals'))).toBe(false);
  });

  it('enforces the per-account daily AI generation budget before provider spend',async()=>{
    const statements:string[]=[];
    const query=async(sql:string)=>{
      statements.push(sql);
      if(sql.includes('SELECT COUNT(*) FILTER')) return {rows:[{daily_count:'20',in_flight_count:'0'}]};
      return {rows:[]};
    };
    const persistence={
      isEnabled:()=>true,
      transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient),
    } as unknown as PersistenceService;
    const generate=async()=>{throw new Error('provider must not be called');};
    const service=new ResearchService(persistence,{generate} as ResearchGenerationProvider);
    await expect(service.generate(
      {userId:'researcher-1',accountId:'paper-a',email:'researcher@example.com',role:'RESEARCHER'},
      {researchBrief:'Evaluate a cautious trend strategy with conservative risk controls.',
        symbol:'BTC/USD',timeframe:'1h',evidenceUrls:[]},
    )).rejects.toThrow(/Daily AI research generation limit/);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_ai_research_runs'))).toBe(false);
  });

  function deployFixture(overrides: { status?: string; parameters?: Record<string, unknown>; riskAssessment?: Record<string, unknown>; failAgentInsert?: boolean } = {}) {
    const statements: string[] = [];
    const proposalRow = {
      proposal_id: 'proposal-2', strategy_name: 'Trend following', symbol: 'BTC/USD', timeframe: '1h',
      parameters: overrides.parameters ?? { fastEmaPeriod: 5, slowEmaPeriod: 15 },
      thesis: 'A reviewed strategy proposal with a cautious testable thesis.',
      evidence: [], evidence_verification: [], risk_assessment: overrides.riskAssessment ?? { maxRiskBudgetUsd: 150 },
      status: 'DEPLOYED', created_by: 'creator', reviewed_by: 'reviewer', reviewed_at: new Date(),
      deployment_mode: 'PAPER', created_at: new Date(), updated_at: new Date(),
      deploy_validation: { strategyParameters: overrides.parameters ?? { fastEmaPeriod: 5, slowEmaPeriod: 15 }, riskBudgetUsd: 150, candles: 90 },
    };
    const query = async (sql: string) => {
      statements.push(sql);
      if (sql.includes('SELECT proposal_id,status,reviewed_by,strategy_name,symbol')) {
        return { rows: [{
          proposal_id: 'proposal-2', status: overrides.status ?? 'APPROVED', reviewed_by: 'reviewer',
          strategy_name: 'Trend following', symbol: 'BTC/USD',
          parameters: proposalRow.parameters, risk_assessment: proposalRow.risk_assessment, evidence_verification: [],
        }] };
      }
      if (sql.includes('INSERT INTO vto_agents')) {
        if (overrides.failAgentInsert) throw new Error('agent insert failed');
        return { rows: [{
          agent_id: 'agent-123', name: 'Trend following', symbol: 'BTC/USD', strategy: 'Trend following', status: 'PAUSED',
          strategy_parameters: proposalRow.parameters, strategy_config_version: 1,
          risk_budget_usd: String(proposalRow.risk_assessment.maxRiskBudgetUsd ?? 250), created_at: new Date(), updated_at: new Date(),
        }] };
      }
      if (sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'")) return { rows: [proposalRow] };
      return { rows: [] };
    };
    const persistence = { isEnabled: () => true, transaction: async (work: (client: PoolClient) => Promise<unknown>) => work({ query } as unknown as PoolClient) } as unknown as PersistenceService;
    return { statements, persistence };
  }
  const reviewer = { userId: 'reviewer', accountId: 'paper-a', email: 'reviewer@example.com', role: 'ADMIN' as const };

  it('creates the paused paper agent with mapped parameters and marks proposal deployed in one transaction',async()=>{
    const { statements, persistence } = deployFixture();
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    const result=await service.deployPaper(reviewer,'proposal-2');
    expect(result.status).toBe('DEPLOYED');
    expect(result.paperAgent.status).toBe('PAUSED');
    expect(result.paperAgent.strategyParameters).toEqual({ fastEmaPeriod: 5, slowEmaPeriod: 15 });
    expect(result.paperAgent.riskBudgetUsd).toBe(150);
    expect(result.deployValidation).toMatchObject({ strategyParameters: { fastEmaPeriod: 5, slowEmaPeriod: 15 }, riskBudgetUsd: 150 });
    expect(Number(result.deployValidation?.candles)).toBeGreaterThanOrEqual(30);
    expect(statements.findIndex(sql=>sql.includes('INSERT INTO vto_agents'))).toBeLessThan(statements.findIndex(sql=>sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'")));
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_agent_strategy_versions'))).toBe(true);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_audit_logs'))).toBe(true);
  });

  it('rejects deployment when proposal parameters do not match the strategy schema',async()=>{
    const { statements, persistence } = deployFixture({ parameters: { lookback: 20 } });
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    await expect(service.deployPaper(reviewer,'proposal-2')).rejects.toThrow(/do not match the Trend following schema/);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_agents'))).toBe(false);
    expect(statements.some(sql=>sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'"))).toBe(false);
  });

  it('rejects deployment when the proposal risk budget is out of bounds',async()=>{
    const { persistence } = deployFixture({ riskAssessment: { maxRiskBudgetUsd: 50000 } });
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    await expect(service.deployPaper(reviewer,'proposal-2')).rejects.toThrow(/risk budget/);
  });

  it('does not mark a proposal deployed if paused agent insertion fails',async()=>{
    const { statements, persistence } = deployFixture({ failAgentInsert: true });
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    await expect(service.deployPaper(reviewer,'proposal-2')).rejects.toThrow('agent insert failed');
    expect(statements.some(sql=>sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'"))).toBe(false);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_audit_logs'))).toBe(false);
  });
});

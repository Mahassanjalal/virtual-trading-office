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
        proposal_id:'proposal-1',strategy_name:'Conservative trend',symbol:'BTC/USD',timeframe:'1h',
        parameters:{lookback:20},thesis:'A testable trend hypothesis requiring independent evaluation.',
        evidence:['https://example.com/source'],risk_assessment:{maxRiskUsd:100},status:'PROPOSED',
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
        draft:{strategyName:'Conservative trend',thesis:'A testable trend hypothesis requiring independent evaluation.',
          parameters:{lookback:20},riskAssessment:{maxRiskUsd:100},evidenceIndices:[0]},
        provider:'openai-compatible' as const,model:'gpt-4.1-mini',promptVersion:'research-proposal-v1' as const,
        inputTokens:120,outputTokens:80,estimatedCostUsd:0.0001,
      }),
    } as ResearchGenerationProvider;
    const service=new ResearchService(persistence,generation);
    const result=await service.generate(
      {userId:'researcher-1',accountId:'paper-a',email:'researcher@example.com',role:'RESEARCHER'},
      {researchBrief:'Evaluate a cautious trend strategy with conservative risk controls.',
        symbol:'BTC/USD',timeframe:'1h',evidenceUrls:['https://example.com/source']},
    );
    expect(result.status).toBe('PROPOSED');
    expect(result.requiresIndependentHumanApproval).toBe(true);
    expect(result.activationRequired).toBe(true);
    expect(result.generation.inputTokens).toBe(120);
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
    const service=new ResearchService(persistence,{} as AgentsService,generation);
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

  it('creates the paused paper agent and marks proposal deployed in one transaction',async()=>{
    const statements:string[]=[];
    const proposalRow={
      proposal_id:'proposal-2',strategy_name:'Reviewed trend',symbol:'BTC/USD',timeframe:'1h',
      parameters:{lookback:20},thesis:'A reviewed strategy proposal with a cautious testable thesis.',
      evidence:[],risk_assessment:{maxRiskUsd:100},status:'DEPLOYED',created_by:'creator',
      reviewed_by:'reviewer',reviewed_at:new Date(),deployment_mode:'PAPER',
      created_at:new Date(),updated_at:new Date(),
    };
    const query=async(sql:string)=>{
      statements.push(sql);
      if(sql.includes('SELECT proposal_id,status,reviewed_by,strategy_name,symbol'))return {rows:[{proposal_id:'proposal-2',status:'APPROVED',reviewed_by:'reviewer',strategy_name:'Reviewed trend',symbol:'BTC/USD'}]};
      if(sql.includes('INSERT INTO vto_agents'))return {rows:[{agent_id:'agent-123',name:'Reviewed trend',symbol:'BTC/USD',strategy:'Reviewed trend',status:'PAUSED',risk_budget_usd:'250',created_at:new Date(),updated_at:new Date()}]};
      if(sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'"))return {rows:[proposalRow]};
      return {rows:[]};
    };
    const persistence={isEnabled:()=>true,transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient)} as unknown as PersistenceService;
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    const result=await service.deployPaper({userId:'reviewer',accountId:'paper-a',email:'reviewer@example.com',role:'ADMIN'},'proposal-2');
    expect(result.status).toBe('DEPLOYED');
    expect(result.paperAgent.status).toBe('PAUSED');
    expect(statements.findIndex(sql=>sql.includes('INSERT INTO vto_agents'))).toBeLessThan(statements.findIndex(sql=>sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'")));
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_audit_logs'))).toBe(true);
  });

  it('does not mark a proposal deployed if paused agent insertion fails',async()=>{
    const statements:string[]=[];
    const query=async(sql:string)=>{
      statements.push(sql);
      if(sql.includes('SELECT proposal_id,status,reviewed_by,strategy_name,symbol'))return {rows:[{proposal_id:'proposal-3',status:'APPROVED',reviewed_by:'reviewer',strategy_name:'Reviewed trend',symbol:'BTC/USD'}]};
      if(sql.includes('INSERT INTO vto_agents'))throw new Error('agent insert failed');
      return {rows:[]};
    };
    const persistence={isEnabled:()=>true,transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient)} as unknown as PersistenceService;
    const service=new ResearchService(persistence,{} as ResearchGenerationProvider);
    await expect(service.deployPaper({userId:'reviewer',accountId:'paper-a',email:'reviewer@example.com',role:'ADMIN'},'proposal-3')).rejects.toThrow('agent insert failed');
    expect(statements.some(sql=>sql.includes("UPDATE vto_strategy_proposals SET status='DEPLOYED'"))).toBe(false);
    expect(statements.some(sql=>sql.includes('INSERT INTO vto_audit_logs'))).toBe(false);
  });
});

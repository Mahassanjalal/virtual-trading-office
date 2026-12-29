import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { AgentsService } from './agents.service';
import type { PersistenceService } from '../persistence/persistence.service';
import type { AgentsRepository } from './agents.repository';

function setup() {
  const persistence = { isEnabled: () => false, load: async () => null, save: async () => undefined } as unknown as PersistenceService;
  const repository = { isEnabled: () => false } as unknown as AgentsRepository;
  return new AgentsService(persistence,repository);
}

describe('agent strategy configuration',()=>{
  it('creates a paused agent with validated persisted strategy parameters and config version',async()=>{
    const service=setup();
    await service.onModuleInit();
    const agent=await service.create({name:'Test breakout',symbol:'BTC/USD',strategy:'Breakout',strategyParameters:{breakoutLookback:8},riskBudgetUsd:200});
    expect(agent.status).toBe('PAUSED');
    expect(agent.strategyParameters).toEqual({breakoutLookback:8});
    expect(agent.strategyConfigVersion).toBe(1);
    expect(agent.riskBudgetUsd).toBe(200);
  });
  it('creates immutable config revisions when strategy parameters are updated',async()=>{
    const service=setup();
    await service.onModuleInit();
    const agent=await service.create({name:'Versioned breakout',symbol:'BTC/USD',strategy:'Breakout'});
    const updated=await service.updateConfig(agent.id,{strategyParameters:{breakoutLookback:9},riskBudgetUsd:350});
    expect(updated.strategyParameters).toEqual({breakoutLookback:9});
    expect(updated.riskBudgetUsd).toBe(350);
    expect(updated.strategyConfigVersion).toBe(2);
  });
  it('requires an agent to be paused before a config revision can be applied',async()=>{
    const service=setup();
    await service.onModuleInit();
    const agent=await service.create({name:'Active config guard',symbol:'BTC/USD',strategy:'Breakout'});
    await service.setStatus(agent.id,'ACTIVE');
    await expect(service.updateConfig(agent.id,{strategyParameters:{breakoutLookback:9}})).rejects.toThrow(/Pause or stop the agent/);
  });
  it('rejects parameter keys that do not belong to the selected strategy',async()=>{
    const service=setup();
    await service.onModuleInit();
    await expect(service.create({name:'Invalid RSI config',symbol:'BTC/USD',strategy:'RSI signals',strategyParameters:{breakoutLookback:5}})).rejects.toThrow(/not supported/);
  });
  it('rejects strategy parameters outside deterministic evaluator bounds',async()=>{
    const service=setup();
    await service.onModuleInit();
    await expect(service.create({name:'Invalid EMA config',symbol:'BTC/USD',strategy:'Trend following',strategyParameters:{fastEmaPeriod:30,slowEmaPeriod:10}})).rejects.toThrow(/greater than fastEmaPeriod/);
  });
});

import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { ResearchService } from './research.service';
import { PersistenceService } from '../persistence/persistence.service';
import { AgentsService } from '../agents/agents.service';
import { ResearchGenerationProvider } from './research-generation.provider';

describe('ResearchService',()=>{
  it('fails closed when durable proposal and audit storage is unavailable',async()=>{
    const persistence={isEnabled:()=>false} as unknown as PersistenceService;
    const service=new ResearchService(persistence, {} as AgentsService, {} as ResearchGenerationProvider);
    await expect(service.list({userId:'u',accountId:'a',email:'e',role:'ADMIN'})).rejects.toThrow(/requires PostgreSQL/);
  });
});

import { describe, expect, it } from 'vitest';
import { ResearchService } from './research.service';
import { PersistenceService } from '../persistence/persistence.service';

describe('ResearchService',()=>{
  it('fails closed when durable proposal and audit storage is unavailable',async()=>{
    const persistence={isEnabled:()=>false} as unknown as PersistenceService;
    const service=new ResearchService(persistence);\n    await expect(service.list({userId:'u',accountId:'a',email:'e',role:'ADMIN'})).rejects.toThrow(/requires PostgreSQL/);
  });
});

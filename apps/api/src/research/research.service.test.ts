import { describe, expect, it } from 'vitest';
import { ResearchService } from './research.service';
import { PersistenceService } from '../persistence/persistence.service';

describe('ResearchService',()=>{
  it('fails closed when durable proposal and audit storage is unavailable',()=>{
    const persistence={isEnabled:()=>false} as unknown as PersistenceService;
    expect(()=>new ResearchService(persistence)).toThrow(/requires PostgreSQL/);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutomationService } from './automation.service';
import type { AgentsService } from '../agents/agents.service';
import type { MarketDataService } from '../market/market-data.service';
import type { OrdersService } from '../orders/orders.service';
import type { OfficeService } from '../office/office.service';
import type { PersistenceService } from '../persistence/persistence.service';

describe('AutomationService account metrics',()=>{
  let service:AutomationService | undefined;
  const office={
    isKillSwitchActive:vi.fn(()=>false),addEvent:vi.fn(),
    refreshAccount:vi.fn(async()=>undefined),
  };
  const market={isFresh:vi.fn(()=>true),getSnapshot:vi.fn(()=>({source:'SIMULATED'}))};
  const orders={refresh:vi.fn(async()=>undefined),matchOpenOrders:vi.fn(async()=>undefined)};
  const agents={list:vi.fn(async()=>[])};
  const persistence={isEnabled:()=>false};

  afterEach(()=>{service?.onModuleDestroy();vi.clearAllMocks();});

  it('reports the active account rather than default-account zeros',async()=>{
    service=new AutomationService(
      agents as unknown as AgentsService,market as unknown as MarketDataService,
      orders as unknown as OrdersService,office as unknown as OfficeService,
      persistence as unknown as PersistenceService,
    );
    await service.start('paper-metrics-a');
    expect(service.status('paper-metrics-a').running).toBe(true);
    expect(service.status('paper-metrics-b').running).toBe(false);
    expect(service.operationalMetrics().find(item=>item.accountId==='paper-metrics-a')?.running).toBe(true);
    service.stop('paper-metrics-a');
    expect(service.operationalMetrics().find(item=>item.accountId==='paper-metrics-a')?.running).toBe(false);
  });

  it('does not acknowledge stop until the in-flight cycle has settled',async()=>{
    let releaseRefresh!:()=>void;
    office.refreshAccount.mockImplementationOnce(()=>new Promise<undefined>(resolve=>{releaseRefresh=()=>resolve(undefined);}));
    service=new AutomationService(
      agents as unknown as AgentsService,market as unknown as MarketDataService,
      orders as unknown as OrdersService,office as unknown as OfficeService,
      persistence as unknown as PersistenceService,
    );
    await service.start('paper-stop-race');
    let stopped=false;
    const stopPromise=service.stopAndWait('paper-stop-race').then(()=>{stopped=true;});
    await Promise.resolve();
    expect(stopped).toBe(false);
    releaseRefresh();
    await stopPromise;
    expect(stopped).toBe(true);
    expect(service.status('paper-stop-race').running).toBe(false);
  });

  it('runs two paper accounts concurrently with independent status and counters',async()=>{
    service=new AutomationService(
      agents as unknown as AgentsService,market as unknown as MarketDataService,
      orders as unknown as OrdersService,office as unknown as OfficeService,
      persistence as unknown as PersistenceService,
    );
    await service.start('paper-metrics-a');
    await service.start('paper-metrics-b');
    expect(service.status('paper-metrics-a').running).toBe(true);
    expect(service.status('paper-metrics-b').running).toBe(true);
    expect(service.operationalMetrics().map(item=>item.accountId).sort()).toEqual(['paper-metrics-a','paper-metrics-b']);
    service.stop('paper-metrics-a');
    expect(service.status('paper-metrics-a').running).toBe(false);
    expect(service.status('paper-metrics-b').running).toBe(true);
  });
});

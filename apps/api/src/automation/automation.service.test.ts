import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationService } from './automation.service';
import type { AgentsService } from '../agents/agents.service';
import type { MarketDataService } from '../market/market-data.service';
import type { OrdersService } from '../orders/orders.service';
import type { OfficeService } from '../office/office.service';
import type { PersistenceService } from '../persistence/persistence.service';
import type { TradingAgent } from '@vto/contracts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}

const activeAgent: TradingAgent = {
  id: 'agent-r1', name: 'Racer', symbol: 'BTC/USD', strategy: 'Momentum',
  strategyParameters: { momentumLookback: 2, momentumThresholdPct: 0.01 },
  strategyConfigVersion: 1, status: 'ACTIVE', riskBudgetUsd: 500,
  createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
};
const risingPrices = Array.from({ length: 100 }, (_, index) => 100 + index * 0.05);

describe('AutomationService account metrics',()=>{
  let service:AutomationService | undefined;
  let office:{isKillSwitchActive:ReturnType<typeof vi.fn>;addEvent:ReturnType<typeof vi.fn>;refreshAccount:ReturnType<typeof vi.fn>;getPortfolio:ReturnType<typeof vi.fn>;heldQuantity:ReturnType<typeof vi.fn>};
  let market:{isFresh:ReturnType<typeof vi.fn>;getSnapshot:ReturnType<typeof vi.fn>;getHistory:ReturnType<typeof vi.fn>;getPrice:ReturnType<typeof vi.fn>};
  let orders:{refresh:ReturnType<typeof vi.fn>;matchOpenOrders:ReturnType<typeof vi.fn>;submit:ReturnType<typeof vi.fn>};
  let agents:{list:ReturnType<typeof vi.fn>};
  let decisions:{record:ReturnType<typeof vi.fn>};
  const persistence={isEnabled:()=>false};

  beforeEach(()=>{
    office={isKillSwitchActive:vi.fn(()=>false),addEvent:vi.fn(),refreshAccount:vi.fn(async()=>undefined),
      getPortfolio:vi.fn(()=>({cash:10000,equity:10000,startingCash:10000,positions:[]})),heldQuantity:vi.fn(()=>0)};
    market={isFresh:vi.fn(()=>true),getSnapshot:vi.fn(()=>({source:'SIMULATED'})),
      getHistory:vi.fn(()=>risingPrices.map((price,index)=>({symbol:'BTC/USD',price,timestamp:new Date(index*1000).toISOString()}))),
      getPrice:vi.fn(()=>risingPrices[risingPrices.length-1])};
    orders={refresh:vi.fn(async()=>undefined),matchOpenOrders:vi.fn(async()=>0),
      submit:vi.fn(async()=>({id:'order-1',status:'FILLED',proposal:{idempotencyKey:'k'},risk:{approved:true,reasons:[]}}))};
    agents={list:vi.fn(async()=>[activeAgent])};
    decisions={record:vi.fn(async()=>undefined)};
  });
  afterEach(()=>{service?.onModuleDestroy();service=undefined;});

  function create(withDecisions = true):AutomationService{
    service=new AutomationService(
      agents as unknown as AgentsService,market as unknown as MarketDataService,
      orders as unknown as OrdersService,office as unknown as OfficeService,
      persistence as unknown as PersistenceService,
      withDecisions ? decisions as never : undefined,
    );
    return service;
  }

  it('reports the active account rather than default-account zeros',async()=>{
    const runner=create();
    await runner.start('paper-metrics-a');
    expect(runner.status('paper-metrics-a').running).toBe(true);
    expect(runner.status('paper-metrics-b').running).toBe(false);
    expect(runner.operationalMetrics().find(item=>item.accountId==='paper-metrics-a')?.running).toBe(true);
    runner.stop('paper-metrics-a');
    expect(runner.operationalMetrics().find(item=>item.accountId==='paper-metrics-a')?.running).toBe(false);
  });

  it('does not acknowledge stop until the in-flight cycle has settled',async()=>{
    const gate=deferred<undefined>();
    office.refreshAccount.mockImplementationOnce(()=>gate.promise);
    const runner=create();
    await runner.start('paper-stop-race');
    let stopped=false;
    const stopPromise=runner.stopAndWait('paper-stop-race').then(()=>{stopped=true;});
    await Promise.resolve();
    expect(stopped).toBe(false);
    gate.resolve(undefined);
    await stopPromise;
    expect(stopped).toBe(true);
    expect(runner.status('paper-stop-race').running).toBe(false);
  });

  it('does not submit an order when stop is requested while a cycle is matching open orders',async()=>{
    const gate=deferred<number>();
    orders.matchOpenOrders.mockImplementationOnce(()=>gate.promise);
    const runner=create();
    await runner.start('paper-stop-before-submit');
    await vi.waitFor(()=>expect(orders.matchOpenOrders).toHaveBeenCalled());

    const stopPromise=runner.stopAndWait('paper-stop-before-submit');
    gate.resolve(0);
    await stopPromise;

    expect(runner.status('paper-stop-before-submit').running).toBe(false);
    expect(agents.list).not.toHaveBeenCalled();
    expect(orders.submit).not.toHaveBeenCalled();
  });

  it('does not submit an order when stop is requested during an in-flight order evaluation',async()=>{
    const gate=deferred<number>();
    orders.matchOpenOrders.mockImplementationOnce(()=>gate.promise);
    const runner=create();
    await runner.start('paper-stop-mid-evaluation');
    await vi.waitFor(()=>expect(orders.matchOpenOrders).toHaveBeenCalled());
    runner.stop('paper-stop-mid-evaluation');
    gate.resolve(0);
    await vi.waitFor(()=>expect(orders.matchOpenOrders).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await Promise.resolve();
    expect(orders.submit).not.toHaveBeenCalled();
    expect(agents.list).not.toHaveBeenCalled();
  });

  it('stops the runner without submitting orders when the kill switch flips mid-cycle',async()=>{
    // First call is the start() pre-check; the next call is the in-cycle check after refreshAccount.
    office.isKillSwitchActive.mockReturnValueOnce(false).mockReturnValue(true);
    const runner=create();
    await runner.start('paper-kill-race');
    await vi.waitFor(()=>expect(runner.status('paper-kill-race').running).toBe(false));

    expect(orders.matchOpenOrders).not.toHaveBeenCalled();
    expect(orders.submit).not.toHaveBeenCalled();
    expect(office.addEvent).toHaveBeenCalledWith('AUTOMATION_STARTED',expect.any(String),undefined,'paper-kill-race');
  });

  it('tags automation orders with the run generation and advances it on stop and restart',async()=>{
    const runner=create();
    await runner.start('paper-generation');
    await vi.waitFor(()=>expect(orders.submit).toHaveBeenCalledTimes(1));
    expect(orders.submit.mock.calls[0][2]).toEqual({ automation: { runGeneration: 1 } });
    expect(orders.matchOpenOrders.mock.calls[0][2]).toEqual({ runGeneration: 1 });
    const firstToken=orders.submit.mock.calls[0][2] as {automation:{runGeneration:number}};

    await runner.stopAndWait('paper-generation');
    await runner.start('paper-generation');
    await vi.waitFor(()=>expect(orders.submit.mock.calls.length).toBeGreaterThanOrEqual(2));
    const afterRestart=orders.submit.mock.calls.at(-1)?.[2] as {automation:{runGeneration:number}};
    // Stop bumps the persisted generation, then the next start bumps it again: the old token can never match.
    expect(afterRestart.automation.runGeneration).toBeGreaterThan(firstToken.automation.runGeneration);
    expect(afterRestart.automation.runGeneration).toBe(firstToken.automation.runGeneration+2);
    await runner.stopAndWait('paper-generation');
  });

  it('writes decision traces for orders and skipped signals but not for HOLD',async()=>{
    const runner=create();
    await runner.start('paper-trace');
    await vi.waitFor(()=>expect(decisions.record).toHaveBeenCalled());
    const entry=decisions.record.mock.calls[0][0];
    expect(entry).toMatchObject({
      accountId:'paper-trace',agentId:'agent-r1',action:'BUY',orderId:'order-1',orderStatus:'FILLED',
      riskApproved:true,configVersion:1,strategy:'Momentum',symbol:'BTC/USD',
    });
    expect(entry.reason).toMatch(/momentum/i);
    expect(entry.cycleId).toMatch(/^[0-9a-f-]{36}$/);
    await runner.stopAndWait('paper-trace');

    // A second run where the agent already holds the symbol records a SKIPPED trace.
    decisions.record.mockClear();
    orders.submit.mockClear();
    office.heldQuantity.mockReturnValue(0.5);
    await runner.start('paper-trace-skip');
    await vi.waitFor(()=>expect(decisions.record).toHaveBeenCalled());
    expect(decisions.record.mock.calls[0][0]).toMatchObject({ action:'SKIPPED', detail:{ skip:'POSITION_ALREADY_OPEN' } });
    expect(orders.submit).not.toHaveBeenCalled();
    await runner.stopAndWait('paper-trace-skip');

    // HOLD signals are not traced.
    decisions.record.mockClear();
    office.heldQuantity.mockReturnValue(0);
    market.getHistory.mockReturnValue(risingPrices.map((price,index)=>({symbol:'BTC/USD',price:100,timestamp:new Date(index*1000).toISOString()})));
    await runner.start('paper-trace-hold');
    await vi.waitFor(()=>expect(runner.status('paper-trace-hold').cycles).toBe(1));
    expect(decisions.record).not.toHaveBeenCalled();
    await runner.stopAndWait('paper-trace-hold');
  });

  it('keeps trading when a decision trace cannot be persisted',async()=>{
    decisions.record.mockRejectedValue(new Error('trace storage unavailable'));
    const errorSpy=vi.spyOn(console,'error').mockImplementation(()=>undefined);
    try{
      const runner=create();
      await runner.start('paper-trace-fail');
      await vi.waitFor(()=>expect(runner.status('paper-trace-fail').cycles).toBe(1));
      expect(orders.submit).toHaveBeenCalledTimes(1);
      expect(runner.status('paper-trace-fail').lastError).toBeUndefined();
      await runner.stopAndWait('paper-trace-fail');
    } finally { errorSpy.mockRestore(); }
  });

  it('runs two paper accounts concurrently with independent status and counters',async()=>{
    const runner=create();
    await runner.start('paper-metrics-a');
    await runner.start('paper-metrics-b');
    expect(runner.status('paper-metrics-a').running).toBe(true);
    expect(runner.status('paper-metrics-b').running).toBe(true);
    expect(runner.operationalMetrics().map(item=>item.accountId).sort()).toEqual(['paper-metrics-a','paper-metrics-b']);
    runner.stop('paper-metrics-a');
    expect(runner.status('paper-metrics-a').running).toBe(false);
    expect(runner.status('paper-metrics-b').running).toBe(true);
  });
});

import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AutomationStatus, TradingAgent } from '@vto/contracts';
import { evaluateStrategy } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
import { AgentDecisionsRepository } from '../agents/decisions.repository';
import { MarketDataService } from '../market/market-data.service';
import { OfficeService } from '../office/office.service';
import { OrdersService } from '../orders/orders.service';
import { PersistenceService } from '../persistence/persistence.service';

const CYCLE_INTERVAL_MS = 10000;
const TRADE_COOLDOWN_MS = 120000;
const MAX_TARGET_NOTIONAL_USD = 300;

interface AccountRunnerState {
  accountId: string;
  timer?: ReturnType<typeof setInterval>;
  running: boolean;
  cycleInProgress: boolean;
  cycles: number;
  signals: number;
  ordersSubmitted: number;
  lastCycleAt?: string;
  lastError?: string;
  lastTradeAt: Map<string, number>;
  releaseRunnerLock?: () => Promise<void>;
  cyclePromise?: Promise<void>;
  /** Current run generation. Orders carry the generation of the cycle that created them. */
  generation: number;
  stopPromise?: Promise<void>;
}

@Injectable()
export class AutomationService implements OnModuleDestroy {
  private readonly runners = new Map<string, AccountRunnerState>();
  private readonly memoryGenerations = new Map<string, number>();

  constructor(
    private readonly agents: AgentsService,
    private readonly market: MarketDataService,
    private readonly orders: OrdersService,
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
    private readonly decisions?: AgentDecisionsRepository,
  ) {}

  onModuleDestroy(): void {
    for (const accountId of this.runners.keys()) this.stop(accountId);
  }

  status(accountId = 'default-paper'): AutomationStatus {
    const runner = this.runners.get(accountId);
    return {
      running: runner?.running ?? false,
      mode: 'PAPER',
      marketSource: this.market.getSnapshot().source,
      intervalMs: CYCLE_INTERVAL_MS,
      cycles: runner?.cycles ?? 0,
      signals: runner?.signals ?? 0,
      ordersSubmitted: runner?.ordersSubmitted ?? 0,
      lastCycleAt: runner?.lastCycleAt,
      lastError: runner?.lastError,
    };
  }

  operationalMetrics() {
    return [...this.runners.values()].map(runner => ({
      accountId: runner.accountId,
      running: runner.running,
      cycles: runner.cycles,
      signals: runner.signals,
      ordersSubmitted: runner.ordersSubmitted,
      lastCycleAt: runner.lastCycleAt,
      lastError: runner.lastError,
    }));
  }

  /**
   * Marks the run as started and advances the persisted run generation. Orders
   * submitted by this run carry the generation; a later stop increments it again.
   */
  private async beginRun(accountId: string): Promise<number> {
    if (this.persistence.isEnabled()) {
      return this.persistence.transaction(async client => {
        const result = await client.query<{ run_generation: string }>(
          `INSERT INTO vto_automation_state(account_id,running,run_generation,updated_at)
           VALUES($1,TRUE,1,NOW())
           ON CONFLICT(account_id) DO UPDATE SET running=TRUE,run_generation=vto_automation_state.run_generation+1,updated_at=NOW()
           RETURNING run_generation::text`,
          [accountId],
        );
        return Number(result.rows[0]?.run_generation ?? 1);
      });
    }
    const next = (this.memoryGenerations.get(accountId) ?? 0) + 1;
    this.memoryGenerations.set(accountId, next);
    return next;
  }

  private async persistStop(accountId: string): Promise<void> {
    try {
      if (this.persistence.isEnabled()) {
        await this.persistence.transaction(client => client.query(
          `INSERT INTO vto_automation_state(account_id,running,run_generation,updated_at)
           VALUES($1,FALSE,1,NOW())
           ON CONFLICT(account_id) DO UPDATE SET running=FALSE,run_generation=vto_automation_state.run_generation+1,updated_at=NOW()`,
          [accountId],
        ));
      } else {
        this.memoryGenerations.set(accountId, (this.memoryGenerations.get(accountId) ?? 0) + 1);
      }
    } catch (error) {
      console.error('VTO automation state persistence failed', error);
    }
  }

  async start(accountId = 'default-paper'): Promise<AutomationStatus> {
    if (this.runners.get(accountId)?.running) return this.status(accountId);
    if (this.office.isKillSwitchActive(accountId)) {
      throw new Error('Deactivate the account paper kill switch before starting the strategy runner.');
    }
    if (!this.market.isFresh()) {
      throw new Error('Market data is not fresh. Wait for a healthy market feed before starting paper automation.');
    }

    let releaseRunnerLock: (() => Promise<void>) | undefined;
    if (this.persistence.isEnabled()) {
      const acquiredLock = await this.persistence.acquireAdvisoryLock(`vto-paper-automation-runner:${accountId}`);
      if (!acquiredLock) throw new Error('Paper automation is already running on another API instance.');
      releaseRunnerLock = acquiredLock;
    }

    const generation = await this.beginRun(accountId);
    const runner: AccountRunnerState = {
      accountId, running: true, cycleInProgress: false,
      cycles: 0, signals: 0, ordersSubmitted: 0,
      lastTradeAt: new Map(), releaseRunnerLock, generation,
    };
    this.runners.set(accountId, runner);
    this.office.addEvent('AUTOMATION_STARTED','Automated strategy runner started in PAPER mode. All orders remain simulated.',undefined,accountId);
    void this.runCycle(runner);
    runner.timer = setInterval(() => void this.runCycle(runner), CYCLE_INTERVAL_MS);
    return this.status(accountId);
  }

  stop(accountId = 'default-paper'): AutomationStatus {
    const runner = this.runners.get(accountId);
    if (!runner?.running) return this.status(accountId);
    if (runner.timer) clearInterval(runner.timer);
    runner.timer = undefined;
    runner.running = false;
    // Any cycle still holding the previous generation is invalidated: the
    // persisted stop increments the same generation under a row lock.
    runner.generation += 1;
    if (!runner.stopPromise) runner.stopPromise = this.persistStop(accountId);
    if (!runner.cycleInProgress) this.releaseRunnerLease(runner);
    return this.status(accountId);
  }

  async stopAndWait(accountId = 'default-paper'): Promise<AutomationStatus> {
    const runner = this.runners.get(accountId);
    this.stop(accountId);
    if (runner?.cyclePromise) await runner.cyclePromise;
    if (runner?.stopPromise) await runner.stopPromise;
    if (runner) this.releaseRunnerLease(runner);
    return this.status(accountId);
  }

  private releaseRunnerLease(runner: AccountRunnerState): void {
    const release = runner.releaseRunnerLock;
    runner.releaseRunnerLock = undefined;
    if (!release) return;
    // Hold the runner advisory lock until the persisted stop has committed, so a
    // new start cannot race the stop of the previous run.
    const finish = async () => {
      try { await runner.stopPromise; } catch { /* stop errors are logged by persistStop */ }
      try { await release(); } catch (error) { console.error('VTO automation lock release failed', error); }
    };
    void finish();
  }

  private runCycle(runner: AccountRunnerState): Promise<void> {
    if (!runner.running || runner.cycleInProgress) return Promise.resolve();
    runner.cycleInProgress = true;
    const cycle = this.executeCycle(runner).catch(error => {
      runner.lastError = error instanceof Error ? error.message : String(error);
      this.office.addEvent('AUTOMATION_ERROR',runner.lastError,undefined,runner.accountId);
    }).finally(() => {
      runner.cycleInProgress = false;
      if (!runner.running) this.releaseRunnerLease(runner);
    });
    runner.cyclePromise = cycle;
    return cycle;
  }

  private async executeCycle(runner: AccountRunnerState): Promise<void> {
    if (!runner.running) return;
    const cycleId = randomUUID();
    const generation = runner.generation;
    await this.office.refreshAccount(runner.accountId);
    if (!runner.running) return;
    if (this.office.isKillSwitchActive(runner.accountId)) {
      this.stop(runner.accountId);
      await runner.stopPromise;
      return;
    }
    if (!this.market.isFresh()) {
      runner.lastError = 'Market feed became stale; paper automation was stopped.';
      this.office.addEvent('AUTOMATION_MARKET_STALE',runner.lastError,undefined,runner.accountId);
      this.stop(runner.accountId);
      await runner.stopPromise;
      return;
    }
    await this.orders.refresh(runner.accountId);
    if (!runner.running) return;
    await this.orders.matchOpenOrders(symbol => this.market.getPrice(symbol), runner.accountId, { runGeneration: generation });
    if (!runner.running) return;
    const activeAgents = (await this.agents.list(runner.accountId)).filter(agent => agent.status === 'ACTIVE');
    for (const agent of activeAgents) {
      if (!runner.running) break;
      await this.evaluateAgent(runner, agent, cycleId, generation);
    }
    if (!runner.running) return;
    runner.cycles += 1;
    runner.lastCycleAt = new Date().toISOString();
    runner.lastError = undefined;
  }

  /** Writes a decision trace without ever failing the trading cycle. */
  private async trace(accountId: string, agent: TradingAgent, cycleId: string, entry: {
    action: 'BUY' | 'SELL' | 'SKIPPED'; reason: string; riskApproved?: boolean; riskReasons?: string[];
    orderId?: string; orderStatus?: string; detail?: Record<string, unknown>;
  }): Promise<void> {
    if (!this.decisions) return;
    try {
      await this.decisions.record({
        accountId, agentId: agent.id, cycleId, symbol: agent.symbol, strategy: agent.strategy,
        configVersion: agent.strategyConfigVersion, ...entry,
      });
    } catch (error) {
      console.error('VTO agent decision trace failed to persist', error);
    }
  }

  private async evaluateAgent(runner: AccountRunnerState, agent: TradingAgent, cycleId: string, generation: number): Promise<void> {
    const accountId = runner.accountId;
    if (!runner.running) return;
    const history = this.market.getHistory(agent.symbol,100).map(tick => tick.price);
    const signal = evaluateStrategy(agent.strategy,history,agent.strategyParameters);
    // HOLD evaluations are intentionally not traced: they repeat every cycle
    // and carry no action. Signals and blocked attempts are traced.
    if (signal.action === 'HOLD') return;
    runner.signals += 1;
    const held = this.office.heldQuantity(agent.symbol,agent.id,accountId);
    const price = this.market.getPrice(agent.symbol);
    if (signal.action === 'BUY' && held > 0) {
      await this.trace(accountId, agent, cycleId, { action: 'SKIPPED', reason: signal.reason, detail: { skip: 'POSITION_ALREADY_OPEN', heldQuantity: held, price } });
      return;
    }
    if (signal.action === 'SELL' && held <= 0) {
      await this.trace(accountId, agent, cycleId, { action: 'SKIPPED', reason: signal.reason, detail: { skip: 'NO_OPEN_POSITION', price } });
      return;
    }
    const sinceTrade = Date.now() - (runner.lastTradeAt.get(agent.id) ?? 0);
    if (sinceTrade < TRADE_COOLDOWN_MS) {
      await this.trace(accountId, agent, cycleId, { action: 'SKIPPED', reason: signal.reason, detail: { skip: 'COOLDOWN', cooldownRemainingMs: TRADE_COOLDOWN_MS - sinceTrade, price } });
      return;
    }
    const snapshot = this.office.getPortfolio(accountId);
    const notional = Math.min(agent.riskBudgetUsd,MAX_TARGET_NOTIONAL_USD,snapshot.cash * 0.03);
    const quantity = signal.action === 'SELL' ? held : Math.floor((notional / price) * 1_000_000) / 1_000_000;
    if (quantity <= 0 || quantity * price < 10 || !runner.running) {
      await this.trace(accountId, agent, cycleId, { action: 'SKIPPED', reason: signal.reason, detail: { skip: 'ORDER_BELOW_MINIMUM', price, notional } });
      return;
    }
    let order;
    try {
      order = await this.orders.submit({
        agentId:agent.id,symbol:agent.symbol,side:signal.action,quantity,limitPrice:price,
        idempotencyKey:`auto-${agent.id}-${signal.action}-${Date.now()}`,
      }, accountId, { automation: { runGeneration: generation } });
    } catch (error) {
      await this.trace(accountId, agent, cycleId, {
        action: signal.action, reason: signal.reason, riskApproved: false,
        detail: { error: error instanceof Error ? error.message : String(error), price, quantity },
      });
      throw error;
    }
    runner.lastTradeAt.set(agent.id,Date.now());
    runner.ordersSubmitted += 1;
    await this.trace(accountId, agent, cycleId, {
      action: signal.action, reason: signal.reason,
      riskApproved: order.risk?.approved ?? false, riskReasons: order.risk?.reasons ?? [],
      orderId: order.id, orderStatus: order.status,
      detail: { price, notional, quantity, strategyParameters: agent.strategyParameters },
    });
    this.office.addEvent('STRATEGY_SIGNAL',`${signal.action}: ${signal.reason} Paper order status ${order.status}.`,agent.id,accountId);
  }
}

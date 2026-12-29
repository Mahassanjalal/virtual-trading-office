import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { AutomationStatus, TradingAgent } from '@vto/contracts';
import { evaluateStrategy } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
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
  releaseRunnerLock?: () => Promise<void>;\n  cyclePromise?: Promise<void>;
}

@Injectable()
export class AutomationService implements OnModuleDestroy {
  private readonly runners = new Map<string, AccountRunnerState>();

  constructor(
    private readonly agents: AgentsService,
    private readonly market: MarketDataService,
    private readonly orders: OrdersService,
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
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

    const runner: AccountRunnerState = {
      accountId, running: true, cycleInProgress: false,
      cycles: 0, signals: 0, ordersSubmitted: 0,
      lastTradeAt: new Map(), releaseRunnerLock,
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
    if (!runner.cycleInProgress) this.releaseRunnerLease(runner);
    return this.status(accountId);
  }

  async stopAndWait(accountId = 'default-paper'): Promise<AutomationStatus> {
    const runner = this.runners.get(accountId);
    this.stop(accountId);
    if (runner?.cyclePromise) await runner.cyclePromise;
    if (runner) this.releaseRunnerLease(runner);
    return this.status(accountId);
  }

  private releaseRunnerLease(runner: AccountRunnerState): void {
    const release = runner.releaseRunnerLock;
    runner.releaseRunnerLock = undefined;
    if (release) void release().catch(error => console.error('VTO automation lock release failed', error));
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
    await this.office.refreshAccount(runner.accountId);
    if (!runner.running) return;
    if (this.office.isKillSwitchActive(runner.accountId)) {
      this.stop(runner.accountId);
      return;
    }
    if (!this.market.isFresh()) {
      runner.lastError = 'Market feed became stale; paper automation was stopped.';
      this.office.addEvent('AUTOMATION_MARKET_STALE',runner.lastError,undefined,runner.accountId);
      this.stop(runner.accountId);
      return;
    }
    await this.orders.refresh(runner.accountId);
    if (!runner.running) return;
    await this.orders.matchOpenOrders(symbol => this.market.getPrice(symbol),runner.accountId);
    if (!runner.running) return;
    const activeAgents = (await this.agents.list(runner.accountId)).filter(agent => agent.status === 'ACTIVE');
    for (const agent of activeAgents) {
      if (!runner.running) break;
      await this.evaluateAgent(runner,agent);
    }
    if (!runner.running) return;
    runner.cycles += 1;
    runner.lastCycleAt = new Date().toISOString();
    runner.lastError = undefined;
  }

  private async evaluateAgent(runner: AccountRunnerState, agent: TradingAgent): Promise<void> {
    const accountId = runner.accountId;
    if (!runner.running) return;
    const history = this.market.getHistory(agent.symbol,100).map(tick => tick.price);
    const signal = evaluateStrategy(agent.strategy,history,agent.strategyParameters);
    if (signal.action === 'HOLD') return;
    runner.signals += 1;
    const held = this.office.heldQuantity(agent.symbol,agent.id,accountId);
    if (signal.action === 'BUY' && held > 0) return;
    if (signal.action === 'SELL' && held <= 0) return;
    if (Date.now() - (runner.lastTradeAt.get(agent.id) ?? 0) < TRADE_COOLDOWN_MS) return;
    const price = this.market.getPrice(agent.symbol);
    const snapshot = this.office.getPortfolio(accountId);
    const notional = Math.min(agent.riskBudgetUsd,MAX_TARGET_NOTIONAL_USD,snapshot.cash * 0.03);
    const quantity = signal.action === 'SELL' ? held : Math.floor((notional / price) * 1_000_000) / 1_000_000;
    if (quantity <= 0 || quantity * price < 10 || !runner.running) return;
    const order = await this.orders.submit({
      agentId:agent.id,symbol:agent.symbol,side:signal.action,quantity,limitPrice:price,
      idempotencyKey:`auto-${agent.id}-${signal.action}-${Date.now()}`,
    },accountId);
    runner.lastTradeAt.set(agent.id,Date.now());
    runner.ordersSubmitted += 1;
    this.office.addEvent('STRATEGY_SIGNAL',`${signal.action}: ${signal.reason} Paper order status ${order.status}.`,agent.id,accountId);
  }
}

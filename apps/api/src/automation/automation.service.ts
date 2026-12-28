import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { AutomationStatus, TradingAgent } from '@vto/contracts';
import { evaluateStrategy } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
import { MarketDataService } from '../market/market-data.service';
import { OfficeService } from '../office/office.service';
import { OrdersService } from '../orders/orders.service';

const CYCLE_INTERVAL_MS = 10000;
const TRADE_COOLDOWN_MS = 120000;
const MAX_TARGET_NOTIONAL_USD = 300;

@Injectable()
export class AutomationService implements OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private cycleInProgress = false;
  private cycles = 0;
  private signals = 0;
  private ordersSubmitted = 0;
  private lastCycleAt?: string;
  private lastError?: string;
  private readonly lastTradeAt = new Map<string, number>();

  constructor(
    private readonly agents: AgentsService,
    private readonly market: MarketDataService,
    private readonly orders: OrdersService,
    private readonly office: OfficeService,
  ) {}
  onModuleDestroy(): void { this.stop(); }
  status(): AutomationStatus {
    return { running: this.running, mode: 'PAPER', marketSource: 'SIMULATED', intervalMs: CYCLE_INTERVAL_MS,
      cycles: this.cycles, signals: this.signals, ordersSubmitted: this.ordersSubmitted,
      lastCycleAt: this.lastCycleAt, lastError: this.lastError };
  }
  start(): AutomationStatus {
    if (this.running) return this.status();
    if (this.office.isKillSwitchActive()) throw new Error('Deactivate the global paper kill switch before starting the strategy runner.');
    this.running = true;
    this.lastError = undefined;
    this.office.addEvent('AUTOMATION_STARTED', 'Automated strategy runner started in paper mode using synthetic market data.');
    void this.runCycle();
    this.timer = setInterval(() => void this.runCycle(), CYCLE_INTERVAL_MS);
    return this.status();
  }
  stop(): AutomationStatus {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.running = false;
    this.office.addEvent('AUTOMATION_STOPPED', 'Automated strategy runner stopped. Existing paper positions remain open.');
    return this.status();
  }
  private async runCycle(): Promise<void> {
    if (!this.running || this.cycleInProgress) return;
    this.cycleInProgress = true;
    try {
      if (this.office.isKillSwitchActive()) { this.stop(); return; }
      for (const agent of this.agents.list().filter(item => item.status === 'ACTIVE')) this.evaluateAgent(agent);
      this.cycles += 1;
      this.lastCycleAt = new Date().toISOString();
      this.lastError = undefined;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.office.addEvent('AUTOMATION_ERROR', this.lastError);
    } finally { this.cycleInProgress = false; }
  }
  private evaluateAgent(agent: TradingAgent): void {
    const history = this.market.getHistory(agent.symbol, 100).map(tick => tick.price);
    const signal = evaluateStrategy(agent.strategy, history);
    if (signal.action === 'HOLD') return;
    this.signals += 1;
    const held = this.office.heldQuantity(agent.symbol, agent.id);
    if (signal.action === 'BUY' && held > 0) return;
    if (signal.action === 'SELL' && held <= 0) return;
    const lastTrade = this.lastTradeAt.get(agent.id) ?? 0;
    if (Date.now() - lastTrade < TRADE_COOLDOWN_MS) return;
    const price = this.market.getPrice(agent.symbol);
    const snapshot = this.office.getPortfolio();
    const notional = Math.min(agent.riskBudgetUsd, MAX_TARGET_NOTIONAL_USD, snapshot.cash * 0.03);
    const quantity = signal.action === 'SELL' ? held : Math.floor((notional / price) * 1_000_000) / 1_000_000;
    if (quantity <= 0 || quantity * price < 10) return;
    const order = this.orders.submit({ agentId: agent.id, symbol: agent.symbol, side: signal.action,
      quantity, limitPrice: price, idempotencyKey: `auto-${agent.id}-${signal.action}-${Date.now()}` });
    this.lastTradeAt.set(agent.id, Date.now());
    this.ordersSubmitted += 1;
    this.office.addEvent('STRATEGY_SIGNAL', `${signal.action}: ${signal.reason} Paper order status ${order.status}.`, agent.id);
  }
}

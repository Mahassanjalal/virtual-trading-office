import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OfficeEvent, PortfolioPosition, PortfolioSnapshot } from '@vto/contracts';
import { PAPER_DAILY_LOSS_LIMIT_USD, PAPER_STARTING_CASH_USD } from '@vto/trading-domain';

@Injectable()
export class OfficeService {
  private killSwitchActive = false;
  private readonly events: OfficeEvent[] = [];
  private cash = PAPER_STARTING_CASH_USD;
  private fees = 0;
  private realizedPnl = 0;
  private ordersToday = 0;
  private readonly positions = new Map<string, number>();
  private readonly averageEntry = new Map<string, number>();
  private readonly markPrices = new Map<string, number>();
  private readonly startedAt = Date.now();

  private positionKey(agentId: string | undefined, symbol: string): string { return `${agentId ?? 'manual'}::${symbol}`; }
  isKillSwitchActive(): boolean { return this.killSwitchActive; }
  activateKillSwitch(): void {
    this.killSwitchActive = true;
    this.addEvent('KILL_SWITCH', 'Global paper-trading kill switch activated. New orders blocked.');
  }
  resumePaperTrading(): void {
    this.killSwitchActive = false;
    this.addEvent('SYSTEM_RESUME', 'Paper trading resumed by operator.');
  }
  addEvent(type: string, message: string, agentId?: string): OfficeEvent {
    const event: OfficeEvent = { id: randomUUID(), type, message, agentId, timestamp: new Date().toISOString(), source: 'PAPER_ENGINE', mode: 'PAPER' };
    this.events.unshift(event);
    if (this.events.length > 250) this.events.length = 250;
    return event;
  }
  listEvents(): OfficeEvent[] { return this.events.slice(0, 100); }
  updateMarkPrice(symbol: string, price: number): void {
    if (Number.isFinite(price) && price > 0) this.markPrices.set(symbol, price);
  }
  getPositions(): PortfolioPosition[] {
    return [...this.positions.entries()].filter(([, quantity]) => quantity !== 0).map(([key, quantity]) => {
      const [owner, symbol] = key.split('::');
      const agentId = owner === 'manual' ? undefined : owner;
      const averageEntryPrice = this.averageEntry.get(key) ?? 0;
      const markPrice = this.markPrices.get(symbol) ?? averageEntryPrice;
      return {
        agentId, symbol, quantity, averageEntryPrice, markPrice,
        marketValueUsd: Math.round(quantity * markPrice * 100) / 100,
        unrealizedPnlUsd: Math.round(quantity * (markPrice - averageEntryPrice) * 100) / 100,
      };
    });
  }
  getPortfolio(): PortfolioSnapshot {
    const positions = this.getPositions();
    const marketValue = positions.reduce((sum, position) => sum + position.marketValueUsd, 0);
    const unrealizedPnl = positions.reduce((sum, position) => sum + position.unrealizedPnlUsd, 0);
    return {
      mode: 'PAPER', currency: 'USD', startingCash: PAPER_STARTING_CASH_USD,
      cash: Math.round(this.cash * 100) / 100, equity: Math.round((this.cash + marketValue) * 100) / 100,
      realizedPnl: Math.round(this.realizedPnl * 100) / 100, unrealizedPnl: Math.round(unrealizedPnl * 100) / 100,
      fees: Math.round(this.fees * 100) / 100, openPositions: positions.length,
      ordersToday: this.ordersToday, dailyLossLimitUsd: PAPER_DAILY_LOSS_LIMIT_USD, positions,
    };
  }
  heldQuantity(symbol: string, agentId?: string): number {
    if (agentId) return this.positions.get(this.positionKey(agentId, symbol)) ?? 0;
    return [...this.positions.entries()].filter(([key]) => key.endsWith(`::${symbol}`)).reduce((sum, [, qty]) => sum + qty, 0);
  }
  averageEntryPriceFor(symbol: string, agentId?: string): number { return this.averageEntry.get(this.positionKey(agentId, symbol)) ?? 0; }
  recordFill(symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL', quantity: number, price: number, fee: number): void {
    const key = this.positionKey(agentId, symbol);
    const current = this.positions.get(key) ?? 0;
    if (side === 'BUY') {
      const nextQty = current + quantity;
      const oldCost = current * (this.averageEntry.get(key) ?? price);
      this.averageEntry.set(key, (oldCost + quantity * price) / nextQty);
      this.positions.set(key, nextQty);
      this.cash -= quantity * price + fee;
    } else {
      this.realizedPnl += (price - (this.averageEntry.get(key) ?? price)) * quantity - fee;
      const remaining = current - quantity;
      if (remaining <= 1e-9) { this.positions.delete(key); this.averageEntry.delete(key); }
      else this.positions.set(key, remaining);
      this.cash += quantity * price - fee;
    }
    this.fees += fee;
    this.ordersToday += 1;
  }
  getUptimeSeconds(): number { return Math.floor((Date.now() - this.startedAt) / 1000); }
}

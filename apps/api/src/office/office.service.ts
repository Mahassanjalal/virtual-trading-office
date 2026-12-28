import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OfficeEvent, PortfolioSnapshot } from '@vto/contracts';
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
  private readonly startedAt = Date.now();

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
  getPortfolio(): PortfolioSnapshot {
    const marketValueAtEntry = [...this.positions.entries()].reduce((sum, [symbol, qty]) => sum + Math.abs(qty) * (this.averageEntry.get(symbol) ?? 0), 0);
    return { mode: 'PAPER', currency: 'USD', startingCash: PAPER_STARTING_CASH_USD, cash: Math.round(this.cash * 100) / 100,
      equity: Math.round((this.cash + marketValueAtEntry) * 100) / 100, realizedPnl: Math.round(this.realizedPnl * 100) / 100,
      unrealizedPnl: 0, fees: Math.round(this.fees * 100) / 100,
      openPositions: [...this.positions.values()].filter(qty => qty !== 0).length,
      ordersToday: this.ordersToday, dailyLossLimitUsd: PAPER_DAILY_LOSS_LIMIT_USD };
  }
  heldQuantity(symbol: string): number { return this.positions.get(symbol) ?? 0; }
  recordFill(symbol: string, side: 'BUY' | 'SELL', quantity: number, price: number, fee: number): void {
    const current = this.positions.get(symbol) ?? 0;
    if (side === 'BUY') {
      const nextQty = current + quantity;
      const oldCost = current * (this.averageEntry.get(symbol) ?? price);
      this.averageEntry.set(symbol, (oldCost + quantity * price) / nextQty);
      this.positions.set(symbol, nextQty);
      this.cash -= quantity * price + fee;
    } else {
      this.realizedPnl += (price - (this.averageEntry.get(symbol) ?? price)) * quantity - fee;
      this.positions.set(symbol, current - quantity);
      this.cash += quantity * price - fee;
    }
    this.fees += fee;
    this.ordersToday += 1;
  }
  getUptimeSeconds(): number { return Math.floor((Date.now() - this.startedAt) / 1000); }
}

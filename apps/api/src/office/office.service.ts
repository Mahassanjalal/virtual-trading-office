import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OfficeEvent, PortfolioPosition, PortfolioSnapshot } from '@vto/contracts';
import { PAPER_DAILY_LOSS_LIMIT_USD, PAPER_STARTING_CASH_USD } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import { EventsRepository } from './events.repository';

interface OfficeLedgerState {
  killSwitchActive: boolean; cash: number; fees: number; realizedPnl: number; ordersToday: number;
  positions: [string, number][]; averageEntry: [string, number][];
}

@Injectable()
export class OfficeService implements OnModuleInit {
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
  constructor(private readonly persistence: PersistenceService, private readonly eventRepository: EventsRepository) {}
  private assertSupportedAccount(accountId: string): void {
    if (accountId !== 'default-paper') throw new Error('This account is not enabled for portfolio or risk operations. Account-scoped office state is not yet available.');
  }

  async onModuleInit(): Promise<void> {
    const ledger = await this.persistence.load<OfficeLedgerState>('office.ledger');
    if (ledger) {
      this.killSwitchActive = ledger.killSwitchActive; this.cash = ledger.cash; this.fees = ledger.fees;
      this.realizedPnl = ledger.realizedPnl; this.ordersToday = ledger.ordersToday;
      ledger.positions.forEach(([key, value]) => this.positions.set(key, value));
      ledger.averageEntry.forEach(([key, value]) => this.averageEntry.set(key, value));
    } else await this.persistLedger();
    if (this.persistence.isEnabled()) {
      const normalized = await this.persistence.transaction(async client => {
        const balance = await client.query<{cash_usd:string;fees_usd:string;realized_pnl_usd:string;orders_today:number;kill_switch_active:boolean}>(
          'SELECT cash_usd::text, fees_usd::text, realized_pnl_usd::text, orders_today, kill_switch_active FROM vto_account_balances WHERE account_id=$1',
          ['default-paper'],
        );
        const positions = await client.query<{owner_key:string;symbol:string;quantity:string;average_entry_price:string}>(
          'SELECT owner_key, symbol, quantity::text, average_entry_price::text FROM vto_positions WHERE account_id=$1',
          ['default-paper'],
        );
        return { balance: balance.rows[0], positions: positions.rows };
      });
      if (normalized.balance) {
        this.cash = Number(normalized.balance.cash_usd);
        this.fees = Number(normalized.balance.fees_usd);
        this.realizedPnl = Number(normalized.balance.realized_pnl_usd);
        this.ordersToday = normalized.balance.orders_today;
        this.killSwitchActive = normalized.balance.kill_switch_active;
        this.positions.clear(); this.averageEntry.clear();
        for (const row of normalized.positions) {
          const key = row.owner_key + '::' + row.symbol;
          this.positions.set(key, Number(row.quantity));
          this.averageEntry.set(key, Number(row.average_entry_price));
        }
      }
    }
    if (this.eventRepository.isEnabled()) {
      this.events.push(...await this.eventRepository.list('default-paper',250));
    } else {
      const savedEvents = await this.persistence.load<OfficeEvent[]>('office.events');
      if (savedEvents) this.events.push(...savedEvents.slice(0, 250));
    }
  }
  private ledgerSnapshot(): OfficeLedgerState {
    return { killSwitchActive: this.killSwitchActive, cash: this.cash, fees: this.fees, realizedPnl: this.realizedPnl,
      ordersToday: this.ordersToday, positions: [...this.positions.entries()], averageEntry: [...this.averageEntry.entries()] };
  }
  private persistLedger(): Promise<void> { return this.persistence.save('office.ledger', this.ledgerSnapshot()); }
  private persistEvents(): void {
    if (!this.eventRepository.isEnabled()) void this.persistence.save('office.events', this.events).catch(error => console.error('VTO event persistence failed', error));
  }
  isKillSwitchActive(accountId = 'default-paper'): boolean { this.assertSupportedAccount(accountId); return this.killSwitchActive; }
  async activateKillSwitch(accountId = 'default-paper'): Promise<void> {
    this.assertSupportedAccount(accountId);
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(async client => {
        await client.query('UPDATE vto_account_balances SET kill_switch_active=TRUE, version=version+1, updated_at=NOW() WHERE account_id=$1', ['default-paper']);
        await client.query(`UPDATE vto_orders SET status='CANCELLED',cancelled_at=NOW(),cancellation_reason='Global paper kill switch activated',updated_at=NOW() WHERE account_id=$1 AND status IN ('PENDING','PARTIALLY_FILLED')`, ['default-paper']);
      });
    }
    this.killSwitchActive = true;
    void this.persistLedger().catch(error => console.error('VTO ledger persistence failed', error));
    this.addEvent('KILL_SWITCH', 'Global paper-trading kill switch activated. New orders blocked.');
  }
  async resumePaperTrading(accountId = 'default-paper'): Promise<void> {
    this.assertSupportedAccount(accountId);
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(async client => {
        await client.query('UPDATE vto_account_balances SET kill_switch_active=FALSE, version=version+1, updated_at=NOW() WHERE account_id=$1', ['default-paper']);
      });
    }
    this.killSwitchActive = false;
    void this.persistLedger().catch(error => console.error('VTO ledger persistence failed', error));
    this.addEvent('SYSTEM_RESUME', 'Paper trading resumed by operator.');
  }
  addEvent(type: string, message: string, agentId?: string, accountId = 'default-paper'): OfficeEvent {
    this.assertSupportedAccount(accountId);
    const event: OfficeEvent = { id: randomUUID(), type, message, agentId, timestamp: new Date().toISOString(), source: 'PAPER_ENGINE', mode: 'PAPER' };
    this.events.unshift(event);
    if (this.events.length > 250) this.events.length = 250;
    this.persistEvents();
    if (this.eventRepository.isEnabled()) void this.eventRepository.append(accountId,event).catch(error => console.error('VTO normalized event append failed',error));
    return event;
  }
  async listEvents(accountId = 'default-paper'): Promise<OfficeEvent[]> {
    this.assertSupportedAccount(accountId);
    if (this.eventRepository.isEnabled()) return this.eventRepository.list(accountId,100);
    return accountId === 'default-paper' ? this.events.slice(0,100) : [];
  }
  updateMarkPrice(symbol: string, price: number): void { if (Number.isFinite(price) && price > 0) this.markPrices.set(symbol, price); }
  getPositions(accountId = 'default-paper'): PortfolioPosition[] {
    this.assertSupportedAccount(accountId);
    return [...this.positions.entries()].filter(([, quantity]) => quantity !== 0).map(([key, quantity]) => {
      const [owner, symbol] = key.split('::'); const agentId = owner === 'manual' ? undefined : owner;
      const averageEntryPrice = this.averageEntry.get(key) ?? 0; const markPrice = this.markPrices.get(symbol) ?? averageEntryPrice;
      return { agentId, symbol, quantity, averageEntryPrice, markPrice,
        marketValueUsd: Math.round(quantity * markPrice * 100) / 100,
        unrealizedPnlUsd: Math.round(quantity * (markPrice - averageEntryPrice) * 100) / 100 };
    });
  }
  getPortfolio(accountId = 'default-paper'): PortfolioSnapshot {
    this.assertSupportedAccount(accountId);
    const positions = this.getPositions(accountId); const marketValue = positions.reduce((sum, position) => sum + position.marketValueUsd, 0);
    const unrealizedPnl = positions.reduce((sum, position) => sum + position.unrealizedPnlUsd, 0);
    return { mode: 'PAPER', currency: 'USD', startingCash: PAPER_STARTING_CASH_USD,
      cash: Math.round(this.cash * 100) / 100, equity: Math.round((this.cash + marketValue) * 100) / 100,
      realizedPnl: Math.round(this.realizedPnl * 100) / 100, unrealizedPnl: Math.round(unrealizedPnl * 100) / 100,
      fees: Math.round(this.fees * 100) / 100, openPositions: positions.length, ordersToday: this.ordersToday,
      dailyLossLimitUsd: PAPER_DAILY_LOSS_LIMIT_USD, positions };
  }
  heldQuantity(symbol: string, agentId?: string, accountId = 'default-paper'): number {
    this.assertSupportedAccount(accountId);
    if (agentId) return this.positions.get(`${agentId}::${symbol}`) ?? 0;
    return [...this.positions.entries()].filter(([key]) => key.endsWith(`::${symbol}`)).reduce((sum, [, qty]) => sum + qty, 0);
  }
  heldManualQuantity(symbol: string, accountId = 'default-paper'): number { this.assertSupportedAccount(accountId); return this.positions.get(`manual::${symbol}`) ?? 0; }
  averageEntryPriceFor(symbol: string, agentId?: string, accountId = 'default-paper'): number { this.assertSupportedAccount(accountId); return this.averageEntry.get(`${agentId ?? 'manual'}::${symbol}`) ?? 0; }
  private applyFillToMemory(symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL', quantity: number, price: number, fee: number, countOrder = true, accountId = 'default-paper'): void {
    this.assertSupportedAccount(accountId);
    const key = `${agentId ?? 'manual'}::${symbol}`; const current = this.positions.get(key) ?? 0; const gross = Math.round(quantity * price * 100) / 100;
    if (side === 'BUY') {
      const nextQty = current + quantity; const oldCost = current * (this.averageEntry.get(key) ?? price);
      this.averageEntry.set(key, (oldCost + quantity * price) / nextQty); this.positions.set(key, nextQty); this.cash -= gross + fee;
    } else {
      this.realizedPnl += (price - (this.averageEntry.get(key) ?? price)) * quantity - fee;
      const remaining = current - quantity;
      if (remaining <= 1e-9) { this.positions.delete(key); this.averageEntry.delete(key); } else this.positions.set(key, remaining);
      this.cash += gross - fee;
    }
    this.fees += fee; if (countOrder) this.ordersToday += 1;
  }
  recordCommittedPendingOrder(accountId = 'default-paper'): void { this.assertSupportedAccount(accountId); this.ordersToday += 1; }
  recordFill(symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL', quantity: number, price: number, fee: number, accountId = 'default-paper'): void {
    this.assertSupportedAccount(accountId);
    this.applyFillToMemory(symbol, agentId, side, quantity, price, fee, true, accountId);
    void this.persistLedger().catch(error => console.error('VTO ledger persistence failed', error));
  }
  recordCommittedFill(symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL', quantity: number, price: number, fee: number, countOrder = true, accountId = 'default-paper'): void {
    this.assertSupportedAccount(accountId);
    this.applyFillToMemory(symbol, agentId, side, quantity, price, fee, countOrder, accountId);
  }
  getUptimeSeconds(): number { return Math.floor((Date.now() - this.startedAt) / 1000); }
}

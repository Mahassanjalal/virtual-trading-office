import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OfficeEvent, PortfolioPosition, PortfolioSnapshot } from '@vto/contracts';
import { PAPER_DAILY_LOSS_LIMIT_USD, PAPER_STARTING_CASH_USD } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import { EventsRepository } from './events.repository';

interface OfficeLedgerState {
  killSwitchActive: boolean;
  startingCash: number;
  cash: number;
  fees: number;
  realizedPnl: number;
  ordersToday: number;
  positions: [string, number][];
  averageEntry: [string, number][];
}

@Injectable()
export class OfficeService implements OnModuleInit {
  private readonly accountStates = new Map<string, OfficeLedgerState>();
  private readonly events = new Map<string, OfficeEvent[]>();
  private readonly markPrices = new Map<string, number>();
  private readonly startedAt = Date.now();

  constructor(private readonly persistence: PersistenceService, private readonly eventRepository: EventsRepository) {}

  private state(accountId = 'default-paper'): OfficeLedgerState {
    let state = this.accountStates.get(accountId);
    if (!state) {
      state = {
        killSwitchActive: false,
        startingCash: PAPER_STARTING_CASH_USD,
        cash: PAPER_STARTING_CASH_USD,
        fees: 0,
        realizedPnl: 0,
        ordersToday: 0,
        positions: [],
        averageEntry: [],
      };
      this.accountStates.set(accountId, state);
    }
    return state;
  }

  private positions(accountId: string): Map<string, number> {
    return new Map(this.state(accountId).positions);
  }

  private averageEntries(accountId: string): Map<string, number> {
    return new Map(this.state(accountId).averageEntry);
  }

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    const legacy = await this.persistence.load<OfficeLedgerState>('office.ledger');
    if (legacy) this.accountStates.set('default-paper', { ...legacy, startingCash: legacy.startingCash ?? PAPER_STARTING_CASH_USD });

    if (this.persistence.isEnabled()) {
      const normalized = await this.persistence.transaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        const balances = await client.query<{
          account_id: string; starting_cash_usd: string; cash_usd: string; fees_usd: string;
          realized_pnl_usd: string; orders_today: number; kill_switch_active: boolean;
        }>(
          'SELECT account_id, starting_cash_usd::text, cash_usd::text, fees_usd::text, realized_pnl_usd::text, orders_today, kill_switch_active FROM vto_account_balances',
        );
        const positions = await client.query<{
          account_id: string; owner_key: string; symbol: string; quantity: string; average_entry_price: string;
        }>(
          'SELECT account_id, owner_key, symbol, quantity::text, average_entry_price::text FROM vto_positions',
        );
        return { balances: balances.rows, positions: positions.rows };
      });

      for (const row of normalized.balances) {
        this.accountStates.set(row.account_id, {
          killSwitchActive: row.kill_switch_active,
          startingCash: Number(row.starting_cash_usd),
          cash: Number(row.cash_usd),
          fees: Number(row.fees_usd),
          realizedPnl: Number(row.realized_pnl_usd),
          ordersToday: row.orders_today,
          positions: [],
          averageEntry: [],
        });
      }
      for (const row of normalized.positions) {
        const state = this.state(row.account_id);
        const key = row.owner_key + '::' + row.symbol;
        state.positions.push([key, Number(row.quantity)]);
        state.averageEntry.push([key, Number(row.average_entry_price)]);
      }

      const accounts = await this.persistence.transaction(client =>
        client.query<{ account_id: string }>('SELECT account_id FROM vto_accounts'),
      );
      for (const account of accounts.rows) {
        this.events.set(account.account_id, await this.eventRepository.list(account.account_id, 250));
      }
    } else {
      const savedEvents = await this.persistence.load<OfficeEvent[]>('office.events');
      if (savedEvents) this.events.set('default-paper', savedEvents.slice(0, 250));
    }
    this.state('default-paper');
    this.events.set('default-paper', this.events.get('default-paper') ?? []);
  }

  async refreshAccount(accountId = 'default-paper'): Promise<void> {
    if (!this.persistence.isEnabled()) return;
    const normalized = await this.persistence.transaction(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const balance = await client.query<{
        starting_cash_usd: string; cash_usd: string; fees_usd: string; realized_pnl_usd: string;
        orders_today: number; kill_switch_active: boolean;
      }>(
        'SELECT starting_cash_usd::text,cash_usd::text,fees_usd::text,realized_pnl_usd::text,orders_today,kill_switch_active FROM vto_account_balances WHERE account_id=$1',
        [accountId],
      );
      const positions = await client.query<{ owner_key: string; symbol: string; quantity: string; average_entry_price: string }>(
        'SELECT owner_key,symbol,quantity::text,average_entry_price::text FROM vto_positions WHERE account_id=$1',
        [accountId],
      );
      return { balance: balance.rows[0], positions: positions.rows };
    });
    if (!normalized.balance) throw new Error('Paper account balance is not initialized.');
    const state = this.state(accountId);
    state.startingCash = Number(normalized.balance.starting_cash_usd);
    state.cash = Number(normalized.balance.cash_usd);
    state.fees = Number(normalized.balance.fees_usd);
    state.realizedPnl = Number(normalized.balance.realized_pnl_usd);
    state.ordersToday = normalized.balance.orders_today;
    state.killSwitchActive = normalized.balance.kill_switch_active;
    state.positions = normalized.positions.map(row => [row.owner_key + '::' + row.symbol, Number(row.quantity)] as [string, number]);
    state.averageEntry = normalized.positions.map(row => [row.owner_key + '::' + row.symbol, Number(row.average_entry_price)] as [string, number]);
  }

  private ledgerSnapshot(accountId: string): OfficeLedgerState {
    const state = this.state(accountId);
    return { ...state, positions: [...state.positions], averageEntry: [...state.averageEntry] };
  }

  private persistLedger(accountId: string): Promise<void> {
    return this.persistence.save(accountId === 'default-paper' ? 'office.ledger' : `office.ledger.${accountId}`, this.ledgerSnapshot(accountId));
  }

  private persistEvents(accountId: string): void {
    if (!this.eventRepository.isEnabled()) {
      void this.persistence.save(accountId === 'default-paper' ? 'office.events' : `office.events.${accountId}`, this.events.get(accountId) ?? [])
        .catch(error => console.error('VTO event persistence failed', error));
    }
  }

  isKillSwitchActive(accountId = 'default-paper'): boolean {
    return this.state(accountId).killSwitchActive;
  }

  async activateKillSwitch(accountId = 'default-paper'): Promise<void> {
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(async client => {
        const result = await client.query(
          'UPDATE vto_account_balances SET kill_switch_active=TRUE, version=version+1, updated_at=NOW() WHERE account_id=$1',
          [accountId],
        );
        if (!result.rowCount) throw new Error('Paper account balance is not initialized.');
        await client.query(
          `UPDATE vto_orders SET status='CANCELLED',cancelled_at=NOW(),cancellation_reason='Account paper kill switch activated',updated_at=NOW() WHERE account_id=$1 AND status IN ('PENDING','PARTIALLY_FILLED')`,
          [accountId],
        );
      });
    }
    this.state(accountId).killSwitchActive = true;
    void this.persistLedger(accountId).catch(error => console.error('VTO ledger persistence failed', error));
    this.addEvent('KILL_SWITCH', 'Account paper-trading kill switch activated. New orders blocked.', undefined, accountId);
  }

  async resumePaperTrading(accountId = 'default-paper'): Promise<void> {
    if (this.persistence.isEnabled()) {
      await this.persistence.transaction(async client => {
        const result = await client.query(
          'UPDATE vto_account_balances SET kill_switch_active=FALSE, version=version+1, updated_at=NOW() WHERE account_id=$1',
          [accountId],
        );
        if (!result.rowCount) throw new Error('Paper account balance is not initialized.');
      });
    }
    this.state(accountId).killSwitchActive = false;
    void this.persistLedger(accountId).catch(error => console.error('VTO ledger persistence failed', error));
    this.addEvent('SYSTEM_RESUME', 'Paper mode resumed by operator for this account.', undefined, accountId);
  }

  addEvent(type: string, message: string, agentId?: string, accountId = 'default-paper'): OfficeEvent {
    const event: OfficeEvent = {
      id: randomUUID(), type, message, agentId, timestamp: new Date().toISOString(),
      source: 'PAPER_ENGINE', mode: 'PAPER',
    };
    const accountEvents = this.events.get(accountId) ?? [];
    accountEvents.unshift(event);
    if (accountEvents.length > 250) accountEvents.length = 250;
    this.events.set(accountId, accountEvents);
    this.persistEvents(accountId);
    if (this.eventRepository.isEnabled()) {
      void this.eventRepository.append(accountId, event)
        .catch(error => console.error('VTO normalized event append failed', error));
    }
    return event;
  }

  async listEvents(accountId = 'default-paper'): Promise<OfficeEvent[]> {
    if (this.eventRepository.isEnabled()) return this.eventRepository.list(accountId, 100);
    return (this.events.get(accountId) ?? []).slice(0, 100);
  }

  updateMarkPrice(symbol: string, price: number): void {
    if (Number.isFinite(price) && price > 0) this.markPrices.set(symbol, price);
  }

  getPositions(accountId = 'default-paper'): PortfolioPosition[] {
    const state = this.state(accountId);
    const averageEntry = new Map(state.averageEntry);
    return state.positions.filter(([, quantity]) => quantity !== 0).map(([key, quantity]) => {
      const [owner, symbol] = key.split('::');
      const agentId = owner === 'manual' ? undefined : owner;
      const averageEntryPrice = averageEntry.get(key) ?? 0;
      const markPrice = this.markPrices.get(symbol) ?? averageEntryPrice;
      return {
        agentId, symbol, quantity, averageEntryPrice, markPrice,
        marketValueUsd: Math.round(quantity * markPrice * 100) / 100,
        unrealizedPnlUsd: Math.round(quantity * (markPrice - averageEntryPrice) * 100) / 100,
      };
    });
  }

  getPortfolio(accountId = 'default-paper'): PortfolioSnapshot {
    const state = this.state(accountId);
    const positions = this.getPositions(accountId);
    const marketValue = positions.reduce((sum, position) => sum + position.marketValueUsd, 0);
    const unrealizedPnl = positions.reduce((sum, position) => sum + position.unrealizedPnlUsd, 0);
    return {
      mode: 'PAPER', currency: 'USD', startingCash: state.startingCash,
      cash: Math.round(state.cash * 100) / 100,
      equity: Math.round((state.cash + marketValue) * 100) / 100,
      realizedPnl: Math.round(state.realizedPnl * 100) / 100,
      unrealizedPnl: Math.round(unrealizedPnl * 100) / 100,
      fees: Math.round(state.fees * 100) / 100,
      openPositions: positions.length, ordersToday: state.ordersToday,
      dailyLossLimitUsd: PAPER_DAILY_LOSS_LIMIT_USD, positions,
    };
  }

  heldQuantity(symbol: string, agentId?: string, accountId = 'default-paper'): number {
    const positions = this.positions(accountId);
    if (agentId) return positions.get(`${agentId}::${symbol}`) ?? 0;
    return [...positions.entries()].filter(([key]) => key.endsWith(`::${symbol}`))
      .reduce((sum, [, quantity]) => sum + quantity, 0);
  }

  heldManualQuantity(symbol: string, accountId = 'default-paper'): number {
    return this.positions(accountId).get(`manual::${symbol}`) ?? 0;
  }

  averageEntryPriceFor(symbol: string, agentId?: string, accountId = 'default-paper'): number {
    return this.averageEntries(accountId).get(`${agentId ?? 'manual'}::${symbol}`) ?? 0;
  }

  private applyFillToMemory(
    symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL',
    quantity: number, price: number, fee: number, countOrder = true, accountId = 'default-paper',
  ): void {
    const state = this.state(accountId);
    const positions = new Map(state.positions);
    const averageEntry = new Map(state.averageEntry);
    const key = `${agentId ?? 'manual'}::${symbol}`;
    const current = positions.get(key) ?? 0;
    const gross = Math.round(quantity * price * 100) / 100;
    if (side === 'BUY') {
      const nextQty = current + quantity;
      const oldCost = current * (averageEntry.get(key) ?? price);
      averageEntry.set(key, (oldCost + quantity * price) / nextQty);
      positions.set(key, nextQty);
      state.cash -= gross + fee;
    } else {
      state.realizedPnl += (price - (averageEntry.get(key) ?? price)) * quantity - fee;
      const remaining = current - quantity;
      if (remaining <= 1e-9) { positions.delete(key); averageEntry.delete(key); }
      else positions.set(key, remaining);
      state.cash += gross - fee;
    }
    state.positions = [...positions.entries()];
    state.averageEntry = [...averageEntry.entries()];
    state.fees += fee;
    if (countOrder) state.ordersToday += 1;
  }

  recordCommittedPendingOrder(accountId = 'default-paper'): void {
    this.state(accountId).ordersToday += 1;
  }

  recordFill(
    symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL',
    quantity: number, price: number, fee: number, accountId = 'default-paper',
  ): void {
    this.applyFillToMemory(symbol, agentId, side, quantity, price, fee, true, accountId);
    void this.persistLedger(accountId).catch(error => console.error('VTO ledger persistence failed', error));
  }

  recordCommittedFill(
    symbol: string, agentId: string | undefined, side: 'BUY' | 'SELL',
    quantity: number, price: number, fee: number, countOrder = true, accountId = 'default-paper',
  ): void {
    this.applyFillToMemory(symbol, agentId, side, quantity, price, fee, countOrder, accountId);
  }

  getUptimeSeconds(): number {
    return Math.floor((Date.now() - this.startedAt) / 1000);
  }
}

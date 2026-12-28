import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { MarketQuote, MarketSnapshot, MarketTick } from '@vto/contracts';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';

const BASE_PRICES: Record<string, number> = { 'BTC/USD': 65000, 'ETH/USD': 3200, 'SOL/USD': 160 };
const TICK_INTERVAL_MS = 5000;
interface MarketState {
  prices: [string, number][]; history: [string, MarketTick[]][]; dayOpen: [string, number][];
  tickCounts: [string, number][]; lastUpdatedAt: string;
}

@Injectable()
export class MarketDataService implements OnModuleInit, OnModuleDestroy {
  private readonly prices = new Map<string, number>(Object.entries(BASE_PRICES));
  private readonly history = new Map<string, MarketTick[]>();
  private readonly dayOpen = new Map<string, number>(Object.entries(BASE_PRICES));
  private readonly tickCounts = new Map<string, number>();
  private timer?: ReturnType<typeof setInterval>;
  private lastUpdatedAt = new Date().toISOString();
  constructor(private readonly office: OfficeService, private readonly persistence: PersistenceService) {
    for (const [symbol, price] of Object.entries(BASE_PRICES)) {
      this.history.set(symbol, [{ symbol, price, timestamp: this.lastUpdatedAt }]);
      this.tickCounts.set(symbol, 1); this.office.updateMarkPrice(symbol, price);
    }
  }
  async onModuleInit(): Promise<void> {
    const saved = await this.persistence.load<MarketState>('market.feed');
    if (saved) {
      this.prices.clear(); saved.prices.forEach(([symbol, price]) => this.prices.set(symbol, price));
      this.history.clear(); saved.history.forEach(([symbol, ticks]) => this.history.set(symbol, ticks));
      this.dayOpen.clear(); saved.dayOpen.forEach(([symbol, price]) => this.dayOpen.set(symbol, price));
      this.tickCounts.clear(); saved.tickCounts.forEach(([symbol, count]) => this.tickCounts.set(symbol, count));
      this.lastUpdatedAt = saved.lastUpdatedAt;
      for (const [symbol, price] of this.prices.entries()) this.office.updateMarkPrice(symbol, price);
    }
    this.timer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
  }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }
  private persist(): Promise<void> {
    return this.persistence.save('market.feed', { prices: [...this.prices.entries()], history: [...this.history.entries()],
      dayOpen: [...this.dayOpen.entries()], tickCounts: [...this.tickCounts.entries()], lastUpdatedAt: this.lastUpdatedAt });
  }
  tick(): MarketTick[] {
    const timestamp = new Date().toISOString(); const ticks: MarketTick[] = [];
    for (const [symbol, current] of this.prices.entries()) {
      const base = BASE_PRICES[symbol]; const drift = ((base - current) / base) * 0.00015;
      const noise = (Math.random() - 0.5) * 0.002; const next = Math.max(base * 0.5, Math.min(base * 1.5, current * (1 + drift + noise)));
      this.prices.set(symbol, next); this.office.updateMarkPrice(symbol, next);
      const item: MarketTick = { symbol, price: Math.round(next * 100) / 100, timestamp };
      const history = this.history.get(symbol) ?? []; history.push(item); if (history.length > 500) history.shift();
      this.history.set(symbol, history); this.tickCounts.set(symbol, (this.tickCounts.get(symbol) ?? 0) + 1); ticks.push(item);
    }
    this.lastUpdatedAt = timestamp;
    if ((this.tickCounts.get('BTC/USD') ?? 0) % 12 === 0) this.office.addEvent('MARKET_SIM_TICK', 'Synthetic market prices updated. This is not live market data.');
    void this.persist().catch(error => console.error('VTO market persistence failed', error));
    return ticks;
  }
  getPrice(symbol: string): number { const price = this.prices.get(symbol); if (!price) throw new Error(`Unsupported market symbol: ${symbol}`); return price; }
  getHistory(symbol: string, limit = 100): MarketTick[] {
    const rows = this.history.get(symbol); if (!rows) throw new Error(`Unsupported market symbol: ${symbol}`);
    return rows.slice(-Math.max(1, Math.min(limit, 500)));
  }
  getSnapshot(): MarketSnapshot {
    const quotes: MarketQuote[] = [...this.prices.entries()].map(([symbol, price]) => ({
      symbol, price: Math.round(price * 100) / 100,
      change24hPct: Math.round(((price - (this.dayOpen.get(symbol) ?? price)) / (this.dayOpen.get(symbol) ?? price)) * 10000) / 100,
      source: 'SIMULATED', updatedAt: this.lastUpdatedAt, tickCount: this.tickCounts.get(symbol) ?? 0,
    }));
    return { source: 'SIMULATED', status: this.timer ? 'RUNNING' : 'STOPPED', tickIntervalMs: TICK_INTERVAL_MS, quotes, lastUpdatedAt: this.lastUpdatedAt };
  }
}

import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { MarketQuote, MarketSnapshot, MarketTick } from '@vto/contracts';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';
import { BinanceMarketDataProvider } from './binance-market.provider';
import { MarketGateway } from './market.gateway';
const BASE_PRICES: Record<string, number> = { 'BTC/USD': 65000, 'ETH/USD': 3200, 'SOL/USD': 160 };
const TICK_INTERVAL_MS = 5000;
const STALE_AFTER_MS = 15000;
interface MarketState { prices: [string, number][]; history: [string, MarketTick[]][]; dayOpen: [string, number][]; tickCounts: [string, number][]; lastUpdatedAt: string; }
@Injectable()
export class MarketDataService implements OnModuleInit, OnModuleDestroy {
  private readonly prices = new Map<string, number>(Object.entries(BASE_PRICES));
  private readonly history = new Map<string, MarketTick[]>();
  private readonly dayOpen = new Map<string, number>(Object.entries(BASE_PRICES));
  private readonly tickCounts = new Map<string, number>();
  private timer?: ReturnType<typeof setInterval>;
  private lastUpdatedAt = '';
  private lastError?: string;
  private readonly source = (process.env.MARKET_DATA_PROVIDER ?? 'binance').toLowerCase() === 'simulated' ? 'SIMULATED' as const : 'BINANCE' as const;
  constructor(private readonly office: OfficeService, private readonly persistence: PersistenceService, private readonly binance: BinanceMarketDataProvider, private readonly gateway: MarketGateway) {
    for (const symbol of Object.keys(BASE_PRICES)) { this.history.set(symbol, []); this.tickCounts.set(symbol, 0); }
  }
  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (this.source === 'SIMULATED') {
      const saved = await this.persistence.load<MarketState>('market.feed');
      if (saved) {
        this.prices.clear(); saved.prices.forEach(([s,p]) => this.prices.set(s,p));
        this.history.clear(); saved.history.forEach(([s,h]) => this.history.set(s,h));
        this.dayOpen.clear(); saved.dayOpen.forEach(([s,p]) => this.dayOpen.set(s,p));
        this.tickCounts.clear(); saved.tickCounts.forEach(([s,c]) => this.tickCounts.set(s,c));
        this.lastUpdatedAt = saved.lastUpdatedAt;
      }
    }
    await this.tick();
    this.timer = setInterval(() => void this.tick(), TICK_INTERVAL_MS);
  }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }
  private persist(): Promise<void> {
    return this.persistence.save('market.feed', { prices:[...this.prices], history:[...this.history], dayOpen:[...this.dayOpen], tickCounts:[...this.tickCounts], lastUpdatedAt:this.lastUpdatedAt });
  }
  async tick(): Promise<MarketTick[]> {
    try {
      const updates = this.source === 'BINANCE' ? await this.binance.fetchQuotes() : [...this.prices.entries()].map(([symbol,current]) => {
        const base=BASE_PRICES[symbol], drift=((base-current)/base)*0.00015, noise=(Math.random()-0.5)*0.002;
        const price=Math.max(base*0.5,Math.min(base*1.5,current*(1+drift+noise)));
        const timestamp=new Date().toISOString();
        return {symbol,price,change24hPct:((price-(this.dayOpen.get(symbol)??base))/(this.dayOpen.get(symbol)??base))*100,timestamp};
      });
      const ticks: MarketTick[]=[];
      for (const update of updates) {
        this.prices.set(update.symbol,update.price);
        this.dayOpen.set(update.symbol,update.price/(1+update.change24hPct/100));
        this.office.updateMarkPrice(update.symbol,update.price);
        const tick={symbol:update.symbol,price:Math.round(update.price*100)/100,timestamp:update.timestamp};
        const history=this.history.get(update.symbol)??[]; history.push(tick); if(history.length>500) history.shift();
        this.history.set(update.symbol,history); this.tickCounts.set(update.symbol,(this.tickCounts.get(update.symbol)??0)+1); ticks.push(tick);
      }
      this.lastUpdatedAt=updates[0]?.timestamp??new Date().toISOString(); this.lastError=undefined;
      if(this.source==='SIMULATED'&&(this.tickCounts.get('BTC/USD')??0)%12===0) this.office.addEvent('MARKET_SIM_TICK','Synthetic market prices updated. This is not live market data.');
      if(this.source==='BINANCE'&&(this.tickCounts.get('BTC/USD')??0)===1) this.office.addEvent('MARKET_PROVIDER_CONNECTED','Connected to Binance public market data. Order execution remains paper-only.');
      void this.persist().catch(error => console.error('VTO market persistence failed', error));
      this.gateway.publishMarketUpdate({ type:'market:update', snapshot:this.getSnapshot(), ticks });
      return ticks;
    } catch(error) {
      this.lastError=error instanceof Error?error.message:String(error);
      this.office.addEvent('MARKET_DATA_ERROR',this.lastError);
      this.gateway.publishMarketUpdate({ type:'market:status', snapshot:this.getSnapshot(), error:this.lastError });
      return [];
    }
  }
  isFresh(): boolean { return Boolean(this.lastUpdatedAt)&&Date.now()-Date.parse(this.lastUpdatedAt)<=STALE_AFTER_MS&&!this.lastError; }
  getPrice(symbol:string):number {
    if(!this.isFresh()) throw new Error('Market data is stale or unavailable; paper automation is blocked.');
    const price=this.prices.get(symbol); if(!price) throw new Error(`Unsupported market symbol: ${symbol}`); return price;
  }
  getHistory(symbol:string,limit=100):MarketTick[] {
    const rows=this.history.get(symbol); if(!rows) throw new Error(`Unsupported market symbol: ${symbol}`);
    return rows.slice(-Math.max(1,Math.min(limit,500)));
  }
  getSnapshot():MarketSnapshot {
    const quotes:MarketQuote[]=[...this.prices.entries()].map(([symbol,price])=>({
      symbol,price:Math.round(price*100)/100,
      change24hPct:Math.round((((price-(this.dayOpen.get(symbol)??price))/(this.dayOpen.get(symbol)??price))*10000))/100,
      source:this.source,updatedAt:this.lastUpdatedAt,tickCount:this.tickCounts.get(symbol)??0,
    }));
    return {source:this.source,status:this.isFresh()?'RUNNING':this.lastError?'STALE':'CONNECTING',tickIntervalMs:TICK_INTERVAL_MS,quotes,lastUpdatedAt:this.lastUpdatedAt,lastError:this.lastError};
  }
}

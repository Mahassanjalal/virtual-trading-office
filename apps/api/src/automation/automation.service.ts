import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { AutomationStatus, TradingAgent } from '@vto/contracts';
import { evaluateStrategy } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
import { MarketDataService } from '../market/market-data.service';
import { OfficeService } from '../office/office.service';
import { OrdersService } from '../orders/orders.service';
import { PersistenceService } from '../persistence/persistence.service';
const CYCLE_INTERVAL_MS=10000, TRADE_COOLDOWN_MS=120000, MAX_TARGET_NOTIONAL_USD=300;
@Injectable()
export class AutomationService implements OnModuleDestroy {
  private timer?:ReturnType<typeof setInterval>; private running=false; private cycleInProgress=false;
  private activeAccountId='default-paper';
  private cycles=0; private signals=0; private ordersSubmitted=0; private lastCycleAt?:string; private lastError?:string;
  private readonly lastTradeAt=new Map<string,number>();
  private releaseRunnerLock?: () => Promise<void>;
  constructor(private readonly agents:AgentsService,private readonly market:MarketDataService,private readonly orders:OrdersService,private readonly office:OfficeService,private readonly persistence:PersistenceService){}
  onModuleDestroy():void{this.stop(this.activeAccountId);}
  operationalMetrics() {
    return {
      running:this.running,accountId:this.activeAccountId,cycles:this.cycles,
      signals:this.signals,ordersSubmitted:this.ordersSubmitted,
      lastCycleAt:this.lastCycleAt,lastError:this.lastError,
    };
  }
  status(accountId='default-paper'):AutomationStatus{
    const belongsToAccount=this.activeAccountId===accountId;
    const running=belongsToAccount&&this.running;
    return {running,mode:'PAPER',marketSource:this.market.getSnapshot().source,intervalMs:CYCLE_INTERVAL_MS,
      cycles:belongsToAccount?this.cycles:0,signals:belongsToAccount?this.signals:0,
      ordersSubmitted:belongsToAccount?this.ordersSubmitted:0,
      lastCycleAt:belongsToAccount?this.lastCycleAt:undefined,lastError:belongsToAccount?this.lastError:undefined};
  }
  async start(accountId='default-paper'):Promise<AutomationStatus>{
    if(this.running){if(this.activeAccountId!==accountId)throw new Error('A paper automation runner is already active for another account.');return this.status(accountId);}
    if(this.office.isKillSwitchActive(accountId))throw new Error('Deactivate the account paper kill switch before starting the strategy runner.');
    if(!this.market.isFresh())throw new Error('Market data is not fresh. Wait for a healthy market feed before starting paper automation.');
    if(this.persistence.isEnabled()){
      const release=await this.persistence.acquireAdvisoryLock(`vto-paper-automation-runner:${accountId}`);
      if(!release)throw new Error('Paper automation is already running on another API instance.');
      this.releaseRunnerLock=release;
    }
    if(this.activeAccountId!==accountId){this.cycles=0;this.signals=0;this.ordersSubmitted=0;this.lastCycleAt=undefined;this.lastTradeAt.clear();}
    this.activeAccountId=accountId;this.running=true;this.lastError=undefined;
    this.office.addEvent('AUTOMATION_STARTED','Automated strategy runner started in PAPER mode. All orders remain simulated.',undefined,accountId);
    void this.runCycle();this.timer=setInterval(()=>void this.runCycle(),CYCLE_INTERVAL_MS);return this.status(accountId);
  }
  stop(accountId='default-paper'):AutomationStatus{if(!this.running||this.activeAccountId!==accountId)return this.status(accountId);if(this.timer)clearInterval(this.timer);this.timer=undefined;this.running=false;const release=this.releaseRunnerLock;this.releaseRunnerLock=undefined;if(release)void release().catch(error=>console.error('VTO automation lock release failed',error));return this.status(accountId);}
  private async runCycle():Promise<void>{
    if(!this.running||this.cycleInProgress)return;this.cycleInProgress=true;
    try{await this.executeCycle();}
    catch(error){this.lastError=error instanceof Error?error.message:String(error);this.office.addEvent('AUTOMATION_ERROR',this.lastError,undefined,this.activeAccountId);}
    finally{this.cycleInProgress=false;}
  }
  private async executeCycle():Promise<void>{
    if(!this.running)return;
    await this.office.refreshAccount(this.activeAccountId);
    if(this.office.isKillSwitchActive(this.activeAccountId)){this.stop(this.activeAccountId);return;}
    if(!this.market.isFresh()){this.lastError='Market feed became stale; paper automation was stopped.';this.office.addEvent('AUTOMATION_MARKET_STALE',this.lastError,undefined,this.activeAccountId);this.stop(this.activeAccountId);return;}
    await this.orders.refresh(this.activeAccountId);
    await this.orders.matchOpenOrders(symbol => this.market.getPrice(symbol),this.activeAccountId);
    for(const agent of (await this.agents.list(this.activeAccountId)).filter(item=>item.status==='ACTIVE')) await this.evaluateAgent(agent,this.activeAccountId);
    this.cycles+=1;this.lastCycleAt=new Date().toISOString();this.lastError=undefined;
  }
  private async evaluateAgent(agent:TradingAgent,accountId:string):Promise<void>{
    const history=this.market.getHistory(agent.symbol,100).map(tick=>tick.price);const signal=evaluateStrategy(agent.strategy,history);
    if(signal.action==='HOLD')return;this.signals+=1;
    const held=this.office.heldQuantity(agent.symbol,agent.id,accountId);
    if(signal.action==='BUY'&&held>0)return;if(signal.action==='SELL'&&held<=0)return;
    if(Date.now()-(this.lastTradeAt.get(agent.id)??0)<TRADE_COOLDOWN_MS)return;
    const price=this.market.getPrice(agent.symbol),snapshot=this.office.getPortfolio(accountId);
    const notional=Math.min(agent.riskBudgetUsd,MAX_TARGET_NOTIONAL_USD,snapshot.cash*0.03);
    const quantity=signal.action==='SELL'?held:Math.floor((notional/price)*1_000_000)/1_000_000;
    if(quantity<=0||quantity*price<10)return;
    const order=await this.orders.submit({agentId:agent.id,symbol:agent.symbol,side:signal.action,quantity,limitPrice:price,idempotencyKey:`auto-${agent.id}-${signal.action}-${Date.now()}`},accountId);
    this.lastTradeAt.set(agent.id,Date.now());this.ordersSubmitted+=1;
    this.office.addEvent('STRATEGY_SIGNAL',`${signal.action}: ${signal.reason} Paper order status ${order.status}.`,agent.id,accountId);
  }
}

import { BadRequestException, Injectable, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OrderProposal, PaperOrder, RiskReason } from '@vto/contracts';
import { evaluatePaperOrder, PAPER_EXECUTION_ERROR_WINDOW_MS, planPaperBookFill, type RiskContext } from '@vto/trading-domain';
import { simulatePaperExecution } from './paper-execution.adapter';
import { AgentsService } from '../agents/agents.service';
import { MarketDataService } from '../market/market-data.service';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';
import { RiskService } from '../risk/risk.service';
import { TradingRepository } from './trading.repository';
import type { AutomationToken, RiskRuntimeInputs } from './locked-risk';
import type { OrderDecisionMeta } from './orders.types';

const PAPER_TAKER_RATE = 0.0004;
const BREAKER_REASONS = new Set<RiskReason>([
  'DAILY_LOSS_LIMIT', 'DRAWDOWN_LIMIT', 'ORDER_RATE_LIMIT', 'EXECUTION_ERROR_BREAKER', 'STALE_MARKET_DATA',
]);
const RISK_REASON_TOKENS: RiskReason[] = [
  'KILL_SWITCH_ACTIVE', 'LIVE_MODE_DISABLED', 'UNKNOWN_SYMBOL', 'INVALID_QUANTITY', 'INVALID_PRICE',
  'ORDER_NOTIONAL_LIMIT', 'DAILY_ORDER_LIMIT', 'DAILY_LOSS_LIMIT', 'STALE_MARKET_DATA', 'INVALID_RISK_CONTEXT',
  'SYMBOL_EXPOSURE_LIMIT', 'PORTFOLIO_EXPOSURE_LIMIT', 'AGENT_EXPOSURE_LIMIT', 'DRAWDOWN_LIMIT', 'ORDER_RATE_LIMIT',
  'EXECUTION_ERROR_BREAKER', 'PERSISTED_BREAKER_ACTIVE', 'AUTOMATION_STOPPED', 'MEMBERSHIP_REVOKED',
];

function parseFillBlockReasons(message: string): RiskReason[] {
  return RISK_REASON_TOKENS.filter(reason => message.includes(reason));
}

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly accountOrders = new Map<string, PaperOrder[]>();
  private readonly accountIdempotency = new Map<string, Map<string, PaperOrder>>();
  private readonly accountExecutionErrors = new Map<string, number[]>();
  private ordersFor(accountId: string): PaperOrder[] { let value=this.accountOrders.get(accountId); if(!value){value=[];this.accountOrders.set(accountId,value);} return value; }
  private idempotencyFor(accountId: string): Map<string,PaperOrder> { let value=this.accountIdempotency.get(accountId); if(!value){value=new Map();this.accountIdempotency.set(accountId,value);} return value; }
  constructor(
    private readonly agents: AgentsService,
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
    private readonly tradingRepository: TradingRepository,
    private readonly market: MarketDataService,
    private readonly risk: RiskService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (this.tradingRepository.isEnabled()) await this.tradingRepository.reconcileAllOrderStates();
    await this.refresh('default-paper');
    if (!this.tradingRepository.isEnabled()) {
      const saved = await this.persistence.load<PaperOrder[]>('orders.history') ?? [];
      this.ordersFor('default-paper').push(...saved.slice(0,2000));
      for (const order of this.ordersFor('default-paper')) this.idempotencyFor('default-paper').set(order.proposal.idempotencyKey,order);
    }
  }
  async refresh(accountId='default-paper'): Promise<void> {
    if (!this.tradingRepository.isEnabled()) return;
    const latest=await this.tradingRepository.listOrders(2000,accountId);
    const orders=this.ordersFor(accountId); orders.splice(0,orders.length,...latest);
    const keys=this.idempotencyFor(accountId); keys.clear(); orders.forEach(order=>keys.set(order.proposal.idempotencyKey,order));
  }
  private persist(accountId='default-paper'): Promise<void> {
    const key=accountId==='default-paper'?'orders.history':`orders.history.${accountId}`;
    return this.persistence.save(key,this.ordersFor(accountId).slice(0,2000));
  }
  reconcile(accountId='default-paper') { return this.tradingRepository.reconcileAccount(accountId); }
  private recordExecutionError(accountId='default-paper'): void {
    const cutoff = Date.now() - PAPER_EXECUTION_ERROR_WINDOW_MS;
    const recent = (this.accountExecutionErrors.get(accountId) ?? []).filter(timestamp => timestamp >= cutoff);
    recent.push(Date.now());
    this.accountExecutionErrors.set(accountId, recent);
  }
  private executionErrorsInWindow(accountId='default-paper'): number {
    const cutoff = Date.now() - PAPER_EXECUTION_ERROR_WINDOW_MS;
    return (this.accountExecutionErrors.get(accountId) ?? []).filter(timestamp => timestamp >= cutoff).length;
  }
  list(accountId='default-paper'): PaperOrder[] { return this.ordersFor(accountId).slice(0,100); }
  listForAgent(agentId:string,accountId='default-paper'): PaperOrder[] { return this.ordersFor(accountId).filter(order=>order.proposal.agentId===agentId).slice(0,2000); }

  /** Current mark prices and feed health are not stored in the trading tables; pass them into the locked transactions. */
  private runtime(accountId: string): RiskRuntimeInputs {
    return {
      marketDataFresh: this.market.isFresh(),
      executionErrorsInWindow: this.executionErrorsInWindow(accountId),
      markPriceFor: (symbol: string) => {
        try {
          const price = typeof this.market.getPrice === 'function' ? this.market.getPrice(symbol) : undefined;
          return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : undefined;
        } catch { return undefined; }
      },
    };
  }

  private mapAgentRaceError(error: unknown): never {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('ACTIVE agent') || message.includes('watch symbol') || message.includes('was not found in this account')) {
      throw new BadRequestException(message);
    }
    throw error;
  }

  async submit(proposal: OrderProposal, accountId = 'default-paper', options: OrderDecisionMeta = {}): Promise<PaperOrder> {
    const { actorUserId, automation } = options;
    await this.office.refreshAccount(accountId);
    if (this.tradingRepository.isEnabled()) await this.refresh(accountId);
    // Fail closed: an account with ledger drift cannot submit new paper orders until reconciliation passes.
    const reconciliation = await this.tradingRepository.reconcileAccount(accountId);
    if (!reconciliation.reconciled) {
      throw new ServiceUnavailableException(
        `Paper trading is paused because account reconciliation found ${reconciliation.issueCount} ledger issue(s): `
        + reconciliation.issues.slice(0, 3).map(issue => issue.code).join(', '),
      );
    }
    const orders=this.ordersFor(accountId); const idempotency=this.idempotencyFor(accountId);
    const prior = idempotency.get(proposal.idempotencyKey);
    if (prior) return prior;

    let agentRiskBudgetUsd = 500;
    let agent: Awaited<ReturnType<AgentsService['get']>> | undefined;
    if (proposal.agentId) {
      agent = await this.agents.get(proposal.agentId,accountId);
      agentRiskBudgetUsd = agent.riskBudgetUsd;
      if (agent.status !== 'ACTIVE') throw new BadRequestException('Orders can only be submitted by an ACTIVE agent');
      if (agent.symbol !== proposal.symbol) throw new BadRequestException('Order symbol does not match the agent watch symbol');
    }
    const sellableQuantity = proposal.agentId
      ? this.office.heldQuantity(proposal.symbol, proposal.agentId, accountId)
      : this.office.heldManualQuantity(proposal.symbol, accountId);
    if (proposal.side === 'SELL' && sellableQuantity < proposal.quantity) {
      throw new BadRequestException('Paper account does not hold enough units to sell; short selling is disabled');
    }

    const execution = simulatePaperExecution(proposal);
    const fillPrice = execution.fillPrice;
    const executionProposal = { ...proposal, limitPrice: fillPrice };
    const notional = execution.notionalUsd;
    const runtime = this.runtime(accountId);

    if (proposal.timeInForce === 'GTC' || proposal.orderType === 'LIMIT') {
      if (proposal.orderType !== 'LIMIT' || proposal.timeInForce !== 'GTC') {
        throw new BadRequestException('Resting paper orders must use orderType=LIMIT and timeInForce=GTC.');
      }
      if (!this.tradingRepository.isEnabled()) throw new BadRequestException('Resting paper orders require PostgreSQL persistence.');
      let result: PaperOrder;
      try {
        // The repository re-evaluates the full risk context from locked database rows and the persisted policy.
        result = await this.tradingRepository.submitPendingOrder({ accountId, proposal, agent, runtime, actorUserId, automation });
      } catch (error) { this.mapAgentRaceError(error); }
      orders.unshift(result);
      idempotency.set(proposal.idempotencyKey, result);
      if (result.status === 'REJECTED') await this.recordRejection(result, accountId, Boolean(automation));
      if (result.status === 'PENDING') await this.office.refreshAccount(accountId);
      this.office.addEvent(result.status === 'PENDING' ? 'PAPER_ORDER_PENDING' : 'ORDER_REJECTED',
        result.status === 'PENDING' ? `Resting ${proposal.side} limit order queued for paper execution at ${proposal.limitPrice}.` : `Resting paper order rejected: ${result.risk.reasons.join(', ')}`,
        proposal.agentId, accountId);
      return result;
    }

    if (this.tradingRepository.isEnabled()) {
      let result: Awaited<ReturnType<TradingRepository['submitPaperOrder']>>;
      try {
        result = await this.tradingRepository.submitPaperOrder({
          accountId, proposal, fillPrice, notionalUsd: notional, feeUsd: execution.feeUsd, agent, runtime, actorUserId, automation,
        });
      } catch (error) { this.mapAgentRaceError(error); }
      const order = result.order;
      await this.office.refreshAccount(accountId);
      if (result.committed) {
        if (order.status === 'REJECTED') await this.recordRejection(order, accountId, Boolean(automation));
        if (order.status === 'FILLED' && order.fillPrice !== null) {
          this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${order.fillPrice.toFixed(2)} (reference ${proposal.limitPrice.toFixed(2)}). Fee ${order.feesUsd} USD.`, proposal.agentId, accountId);
        } else {
          this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${order.risk.reasons.join(', ')}`, proposal.agentId, accountId);
        }
      }
      orders.unshift(order);
      idempotency.set(proposal.idempotencyKey, order);
      return order;
    }

    // In-memory mode (no PostgreSQL): evaluate with the account policy and in-memory office state.
    const policy = await this.risk.getPolicy(accountId);
    const activeBreakers = await this.risk.activeBreakers(accountId);
    const snapshot = this.office.getPortfolio(accountId);
    const dailyLossUsd = Math.max(0, snapshot.startingCash - snapshot.equity);
    const dailyDrawdownPct = snapshot.startingCash > 0
      ? (Math.max(0, snapshot.startingCash - snapshot.equity) / snapshot.startingCash) * 100 : 0;
    const symbolExposure = snapshot.positions.filter(item => item.symbol === proposal.symbol)
      .reduce((sum, item) => sum + item.marketValueUsd, 0);
    const portfolioExposure = snapshot.positions.reduce((sum, item) => sum + item.marketValueUsd, 0);
    const agentExposure = proposal.agentId
      ? snapshot.positions.filter(item => item.agentId === proposal.agentId).reduce((sum, item) => sum + item.marketValueUsd, 0)
      : undefined;
    const orderCutoff = Date.now() - policy.orderRateWindowMs;
    const ordersInWindow = orders.filter(order => Date.parse(order.createdAt) >= orderCutoff).length;
    const riskContext: RiskContext = {
      killSwitchActive: this.office.isKillSwitchActive(accountId),
      liveTradingEnabled: false,
      ordersToday: snapshot.ordersToday,
      dailyLossUsd,
      maxOrderNotionalUsd: policy.maxOrderNotionalUsd,
      maxOrdersPerDay: policy.maxOrdersPerDay,
      dailyLossLimitUsd: policy.dailyLossLimitUsd,
      marketDataFresh: runtime.marketDataFresh,
      currentSymbolExposureUsd: symbolExposure,
      maxSymbolExposureUsd: policy.maxSymbolExposureUsd,
      currentPortfolioExposureUsd: portfolioExposure,
      maxPortfolioExposureUsd: policy.maxPortfolioExposureUsd,
      ...(agentExposure === undefined ? {} : { currentAgentExposureUsd: agentExposure, maxAgentExposureUsd: policy.maxAgentExposureUsd }),
      dailyDrawdownPct,
      maxDailyDrawdownPct: policy.maxDailyDrawdownPct,
      ordersInWindow,
      maxOrdersInWindow: policy.maxOrdersInWindow,
      executionErrorsInWindow: runtime.executionErrorsInWindow,
      maxExecutionErrorsInWindow: policy.maxExecutionErrorsInWindow,
      activeBreakers,
    };
    const risk = evaluatePaperOrder(executionProposal, riskContext);
    if (notional > agentRiskBudgetUsd && !risk.reasons.includes('ORDER_NOTIONAL_LIMIT')) {
      risk.approved = false; risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }
    if (proposal.side === 'BUY' && notional + execution.feeUsd > snapshot.cash) {
      risk.approved = false; if (!risk.reasons.includes('ORDER_NOTIONAL_LIMIT')) risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }

    if (!risk.approved) {
      const rejected: PaperOrder = { id: randomUUID(), proposal, status: 'REJECTED', mode: 'PAPER', notionalUsd: notional, feesUsd: 0, fillPrice: null, risk, createdAt: new Date().toISOString() };
      orders.unshift(rejected); idempotency.set(proposal.idempotencyKey, rejected);
      this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${risk.reasons.join(', ')}`, proposal.agentId, accountId);
      await this.recordRejection(rejected, accountId, Boolean(automation));
      void this.persist(accountId).catch(error => console.error('VTO order persistence failed', error));
      return rejected;
    }
    const fee = execution.feeUsd;
    this.office.recordFill(proposal.symbol, proposal.agentId, proposal.side, proposal.quantity, fillPrice, fee, accountId);
    const filled: PaperOrder = { id: randomUUID(), proposal, status: 'FILLED', mode: 'PAPER', notionalUsd: notional, feesUsd: fee, fillPrice, risk, createdAt: new Date().toISOString() };
    orders.unshift(filled); idempotency.set(proposal.idempotencyKey, filled);
    this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${fillPrice.toFixed(2)} (reference ${proposal.limitPrice.toFixed(2)}). Fee ${fee} USD.`, proposal.agentId, accountId);
    void this.persist(accountId).catch(error => console.error('VTO order persistence failed', error));
    return filled;
  }

  /** Persists breaker trips for a rejected order. Non-breaker reasons are ignored. */
  private async recordRejection(order: PaperOrder, accountId: string, automated: boolean): Promise<void> {
    const reasons = order.risk.reasons.filter(reason => BREAKER_REASONS.has(reason));
    if (reasons.length === 0) return;
    await this.risk.recordBreakerTrips(accountId, order.risk.reasons, {
      orderId: order.id, source: automated ? 'AUTOMATION' : 'ORDER_API',
      details: { reasons, agentId: order.proposal.agentId ?? null },
    });
  }

  async applyFill(orderId: string, quantity: number, referencePrice: number, accountId = 'default-paper', automation?: AutomationToken): Promise<PaperOrder> {
    if (!this.tradingRepository.isEnabled()) throw new BadRequestException('Resting paper orders require PostgreSQL.');
    const order = this.ordersFor(accountId).find(item => item.id === orderId) ?? (await this.tradingRepository.listOrders(2000, accountId)).find(item => item.id === orderId);
    if (!order) throw new BadRequestException('Paper order not found.');
    if (order.status !== 'PENDING' && order.status !== 'PARTIALLY_FILLED') throw new BadRequestException('Only open paper orders can receive fills.');
    if (order.proposal.side === 'BUY' && referencePrice > order.proposal.limitPrice) throw new BadRequestException('Buy limit cannot fill above its limit price.');
    if (order.proposal.side === 'SELL' && referencePrice < order.proposal.limitPrice) throw new BadRequestException('Sell limit cannot fill below its limit price.');
    const execution = simulatePaperExecution({ ...order.proposal, quantity, limitPrice: referencePrice });
    if (order.proposal.side === 'BUY' && execution.fillPrice > order.proposal.limitPrice) throw new BadRequestException('Simulated slippage would breach the buy limit.');
    if (order.proposal.side === 'SELL' && execution.fillPrice < order.proposal.limitPrice) throw new BadRequestException('Simulated slippage would breach the sell limit.');
    let updated: PaperOrder;
    try {
      // The fill transaction re-evaluates the full risk context from locked state.
      updated = await this.tradingRepository.applyPaperFill(orderId, quantity, execution.fillPrice, execution.feeUsd, accountId, this.runtime(accountId), automation);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('risk checks')) {
        await this.risk.recordBreakerTrips(accountId, parseFillBlockReasons(message), {
          orderId, source: automation ? 'AUTOMATION' : 'ORDER_API',
        });
      } else if (!message.includes('kill switch') && !message.includes('automation runner stopped')) {
        this.recordExecutionError(accountId);
      }
      throw new BadRequestException(message || 'Paper fill failed.');
    }
    const orders=this.ordersFor(accountId);
    const index = orders.findIndex(item => item.id === orderId);
    if (index >= 0) orders[index] = updated; else orders.unshift(updated);
    this.idempotencyFor(accountId).set(updated.proposal.idempotencyKey, updated);
    await this.office.refreshAccount(accountId);
    this.office.addEvent('PAPER_PARTIAL_FILL', `${updated.proposal.side} ${quantity} ${updated.proposal.symbol} simulated at ${execution.fillPrice}; order state ${updated.status}.`, updated.proposal.agentId, accountId);
    return updated;
  }

  async cancel(orderId: string, reason?: string, accountId = 'default-paper'): Promise<PaperOrder> {
    if (!this.tradingRepository.isEnabled()) throw new BadRequestException('Order cancellation requires PostgreSQL.');
    let updated: PaperOrder;
    try { updated = await this.tradingRepository.cancelOpenOrder(orderId, reason, accountId); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Order cancellation failed.'); }
    const orders=this.ordersFor(accountId);
    const index = orders.findIndex(item => item.id === orderId);
    if (index >= 0) orders[index] = updated; else orders.unshift(updated);
    this.idempotencyFor(accountId).set(updated.proposal.idempotencyKey, updated);
    this.office.addEvent('PAPER_ORDER_CANCELLED', `Paper order ${orderId} cancelled.`, updated.proposal.agentId, accountId);
    return updated;
  }

  async matchOpenOrders(getMarketPrice: (symbol: string) => number, accountId = 'default-paper', automation?: AutomationToken): Promise<number> {
    if (!this.tradingRepository.isEnabled()) return 0;
    let fills = 0;
    const openOrders = this.ordersFor(accountId).filter(order => order.status === 'PENDING' || order.status === 'PARTIALLY_FILLED');
    for (const order of openOrders) {
      const marketPrice = getMarketPrice(order.proposal.symbol);
      const crossed = order.proposal.side === 'BUY'
        ? marketPrice <= order.proposal.limitPrice
        : marketPrice >= order.proposal.limitPrice;
      if (!crossed) continue;
      const remaining = order.proposal.quantity - (order.filledQuantity ?? 0);
      // Simulated order book: the order walks a synthetic ladder of price levels
      // within its limit, and each cycle can only take a slice of top-level depth.
      // applyFill adds the paper taker spread/slippage on top of the walk price.
      const effectiveLimit = order.proposal.side === 'BUY'
        ? order.proposal.limitPrice / (1 + PAPER_TAKER_RATE)
        : order.proposal.limitPrice / (1 - PAPER_TAKER_RATE);
      const plan = planPaperBookFill({
        side: order.proposal.side, remainingQuantity: remaining, limitPrice: effectiveLimit, marketPrice,
      });
      if (plan.fillQuantity <= 0 || plan.averagePrice === null) continue;
      try {
        await this.applyFill(order.id, plan.fillQuantity, plan.averagePrice, accountId, automation);
        fills += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('automation runner stopped')) break;
        if (!message.includes('limit') && !message.includes('slippage') && !message.includes('no longer open') && !message.includes('remaining order quantity')) throw error;
      }
    }
    return fills;
  }

}

import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OrderProposal, PaperOrder } from '@vto/contracts';
import { evaluatePaperOrder } from '@vto/trading-domain';
import { simulatePaperExecution } from './paper-execution.adapter';
import { AgentsService } from '../agents/agents.service';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';
import { TradingRepository } from './trading.repository';

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly accountOrders = new Map<string, PaperOrder[]>();
  private readonly accountIdempotency = new Map<string, Map<string, PaperOrder>>();
  private ordersFor(accountId: string): PaperOrder[] { let value=this.accountOrders.get(accountId); if(!value){value=[];this.accountOrders.set(accountId,value);} return value; }
  private idempotencyFor(accountId: string): Map<string,PaperOrder> { let value=this.accountIdempotency.get(accountId); if(!value){value=new Map();this.accountIdempotency.set(accountId,value);} return value; }
  constructor(
    private readonly agents: AgentsService,
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
    private readonly tradingRepository: TradingRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.tradingRepository.isEnabled()) await this.tradingRepository.reconcileOrderState('default-paper');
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
  list(accountId='default-paper'): PaperOrder[] { return this.ordersFor(accountId).slice(0,100); }
  listForAgent(agentId:string,accountId='default-paper'): PaperOrder[] { return this.ordersFor(accountId).filter(order=>order.proposal.agentId===agentId).slice(0,2000); }

  async submit(proposal: OrderProposal, accountId = 'default-paper'): Promise<PaperOrder> {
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
    const snapshot = this.office.getPortfolio(accountId);
    const dailyLossUsd = Math.max(0, snapshot.startingCash - snapshot.equity);
    const risk = evaluatePaperOrder(executionProposal, {
      killSwitchActive: this.office.isKillSwitchActive(accountId),
      liveTradingEnabled: false,
      ordersToday: snapshot.ordersToday,
      dailyLossUsd,
    });
    if (notional > agentRiskBudgetUsd) { risk.approved = false; risk.reasons.push('ORDER_NOTIONAL_LIMIT'); }
    if (proposal.side === 'BUY' && notional + execution.feeUsd > snapshot.cash) {
      risk.approved = false; risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }

    if (proposal.timeInForce === 'GTC' || proposal.orderType === 'LIMIT') {
      if (proposal.orderType !== 'LIMIT' || proposal.timeInForce !== 'GTC') {
        throw new BadRequestException('Resting paper orders must use orderType=LIMIT and timeInForce=GTC.');
      }
      if (!this.tradingRepository.isEnabled()) throw new BadRequestException('Resting paper orders require PostgreSQL persistence.');
      const result = await this.tradingRepository.submitPendingOrder({ accountId, proposal, risk, agent });
      orders.unshift(result);
      idempotency.set(proposal.idempotencyKey, result);
      if (result.status === 'PENDING') this.office.recordCommittedPendingOrder(accountId);
      this.office.addEvent(result.status === 'PENDING' ? 'PAPER_ORDER_PENDING' : 'ORDER_REJECTED',
        result.status === 'PENDING' ? `Resting ${proposal.side} limit order queued for paper execution at ${proposal.limitPrice}.` : `Resting paper order rejected: ${result.risk.reasons.join(', ')}`,
        proposal.agentId, accountId);
      return result;
    }

    if (this.tradingRepository.isEnabled()) {
      const fee = risk.approved ? execution.feeUsd : 0;
      const result = await this.tradingRepository.submitPaperOrder({
        accountId, proposal, risk, fillPrice, notionalUsd: notional, feeUsd: fee, agent,
      });
      const order = result.order;
      if (result.committed) {
        if (order.status === 'FILLED' && order.fillPrice !== null) {
          this.office.recordCommittedFill(proposal.symbol, proposal.agentId, proposal.side, proposal.quantity, order.fillPrice, order.feesUsd, true, accountId);
          this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${order.fillPrice.toFixed(2)} (reference ${proposal.limitPrice.toFixed(2)}). Fee ${order.feesUsd} USD.`, proposal.agentId, accountId);
        } else {
          this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${order.risk.reasons.join(', ')}`, proposal.agentId, accountId);
        }
      }
      orders.unshift(order);
      idempotency.set(proposal.idempotencyKey, order);
      return order;
    }

    if (!risk.approved) {
      const rejected: PaperOrder = { id: randomUUID(), proposal, status: 'REJECTED', mode: 'PAPER', notionalUsd: notional, feesUsd: 0, fillPrice: null, risk, createdAt: new Date().toISOString() };
      orders.unshift(rejected); idempotency.set(proposal.idempotencyKey, rejected);
      this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${risk.reasons.join(', ')}`, proposal.agentId, accountId);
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
  async applyFill(orderId: string, quantity: number, referencePrice: number, accountId = 'default-paper'): Promise<PaperOrder> {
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
      updated = await this.tradingRepository.applyPaperFill(orderId, quantity, execution.fillPrice, execution.feeUsd, accountId);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Paper fill failed.');
    }
    const orders=this.ordersFor(accountId);
    const index = orders.findIndex(item => item.id === orderId);
    if (index >= 0) orders[index] = updated; else orders.unshift(updated);
    this.idempotencyFor(accountId).set(updated.proposal.idempotencyKey, updated);
    this.office.recordCommittedFill(updated.proposal.symbol, updated.proposal.agentId, updated.proposal.side, quantity, execution.fillPrice, execution.feeUsd, false, accountId);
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

  async matchOpenOrders(getMarketPrice: (symbol: string) => number, accountId = 'default-paper'): Promise<number> {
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
      // Deterministic simulated liquidity: at most 25% of the remaining size per
      // automation cycle. This is explicitly a paper fill model, not an order book.
      const candidate = Math.floor(remaining * 0.25 * 1_000_000) / 1_000_000;
      const quantity = candidate < 0.000001 ? remaining : candidate;
      try {
        await this.applyFill(order.id, quantity, marketPrice, accountId);
        fills += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('limit') && !message.includes('slippage') && !message.includes('no longer open') && !message.includes('remaining order quantity')) throw error;
      }
    }
    return fills;
  }

}

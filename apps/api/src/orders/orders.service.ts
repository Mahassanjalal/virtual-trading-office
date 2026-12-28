import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OrderProposal, PaperOrder } from '@vto/contracts';
import { calculateOrderNotional, evaluatePaperOrder, PAPER_FEE_RATE } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';
import { TradingRepository } from './trading.repository';

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly orders: PaperOrder[] = [];
  private readonly idempotency = new Map<string, PaperOrder>();
  constructor(
    private readonly agents: AgentsService,
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
    private readonly tradingRepository: TradingRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = this.tradingRepository.isEnabled()
      ? await this.tradingRepository.listOrders(2000)
      : await this.persistence.load<PaperOrder[]>('orders.history') ?? [];
    this.orders.push(...saved.slice(0, 2000));
    this.orders.forEach(order => this.idempotency.set(order.proposal.idempotencyKey, order));
  }

  private persist(): Promise<void> {
    return this.persistence.save('orders.history', this.orders.slice(0, 2000));
  }
  list(): PaperOrder[] { return this.orders.slice(0, 100); }
  listForAgent(agentId: string): PaperOrder[] {
    return this.orders.filter(order => order.proposal.agentId === agentId).slice(0, 2000);
  }

  async submit(proposal: OrderProposal): Promise<PaperOrder> {
    const prior = this.idempotency.get(proposal.idempotencyKey);
    if (prior) return prior;

    let agentRiskBudgetUsd = 500;
    let agent: ReturnType<AgentsService['get']> | undefined;
    if (proposal.agentId) {
      agent = this.agents.get(proposal.agentId);
      agentRiskBudgetUsd = agent.riskBudgetUsd;
      if (agent.status !== 'ACTIVE') throw new BadRequestException('Orders can only be submitted by an ACTIVE agent');
      if (agent.symbol !== proposal.symbol) throw new BadRequestException('Order symbol does not match the agent watch symbol');
    }
    const sellableQuantity = proposal.agentId
      ? this.office.heldQuantity(proposal.symbol, proposal.agentId)
      : this.office.heldManualQuantity(proposal.symbol);
    if (proposal.side === 'SELL' && sellableQuantity < proposal.quantity) {
      throw new BadRequestException('Paper account does not hold enough units to sell; short selling is disabled');
    }

    const spreadRate = 4 / 10000;
    const slippageRate = 2 / 10000;
    const fillPrice = proposal.limitPrice * (proposal.side === 'BUY' ? 1 + spreadRate / 2 + slippageRate : 1 - spreadRate / 2 - slippageRate);
    const executionProposal = { ...proposal, limitPrice: fillPrice };
    const notional = calculateOrderNotional(proposal.quantity, fillPrice);
    const snapshot = this.office.getPortfolio();
    const dailyLossUsd = Math.max(0, snapshot.startingCash - snapshot.equity);
    const risk = evaluatePaperOrder(executionProposal, {
      killSwitchActive: this.office.isKillSwitchActive(),
      liveTradingEnabled: false,
      ordersToday: snapshot.ordersToday,
      dailyLossUsd,
    });
    if (notional > agentRiskBudgetUsd) { risk.approved = false; risk.reasons.push('ORDER_NOTIONAL_LIMIT'); }
    if (proposal.side === 'BUY' && notional + notional * PAPER_FEE_RATE > snapshot.cash) {
      risk.approved = false; risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }

    if (this.tradingRepository.isEnabled()) {
      const fee = risk.approved ? Math.round(notional * PAPER_FEE_RATE * 100) / 100 : 0;
      const result = await this.tradingRepository.submitPaperOrder({
        proposal, risk, fillPrice, notionalUsd: notional, feeUsd: fee, agent,
      });
      const order = result.order;
      if (result.committed) {
        if (order.status === 'FILLED' && order.fillPrice !== null) {
          this.office.recordCommittedFill(proposal.symbol, proposal.agentId, proposal.side, proposal.quantity, order.fillPrice, order.feesUsd);
          this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${order.fillPrice.toFixed(2)} (reference ${proposal.limitPrice.toFixed(2)}). Fee ${order.feesUsd} USD.`, proposal.agentId);
        } else {
          this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${order.risk.reasons.join(', ')}`, proposal.agentId);
        }
      }
      this.orders.unshift(order);
      this.idempotency.set(proposal.idempotencyKey, order);
      return order;
    }

    if (!risk.approved) {
      const rejected: PaperOrder = { id: randomUUID(), proposal, status: 'REJECTED', mode: 'PAPER', notionalUsd: notional, feesUsd: 0, fillPrice: null, risk, createdAt: new Date().toISOString() };
      this.orders.unshift(rejected); this.idempotency.set(proposal.idempotencyKey, rejected);
      this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${risk.reasons.join(', ')}`, proposal.agentId);
      void this.persist().catch(error => console.error('VTO order persistence failed', error));
      return rejected;
    }
    const fee = Math.round(notional * PAPER_FEE_RATE * 100) / 100;
    this.office.recordFill(proposal.symbol, proposal.agentId, proposal.side, proposal.quantity, fillPrice, fee);
    const filled: PaperOrder = { id: randomUUID(), proposal, status: 'FILLED', mode: 'PAPER', notionalUsd: notional, feesUsd: fee, fillPrice, risk, createdAt: new Date().toISOString() };
    this.orders.unshift(filled); this.idempotency.set(proposal.idempotencyKey, filled);
    this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${fillPrice.toFixed(2)} (reference ${proposal.limitPrice.toFixed(2)}). Fee ${fee} USD.`, proposal.agentId);
    void this.persist().catch(error => console.error('VTO order persistence failed', error));
    return filled;
  }
}

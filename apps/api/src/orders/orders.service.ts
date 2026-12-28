import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { OrderProposal, PaperOrder } from '@vto/contracts';
import { calculateOrderNotional, evaluatePaperOrder, PAPER_FEE_RATE } from '@vto/trading-domain';
import { AgentsService } from '../agents/agents.service';
import { OfficeService } from '../office/office.service';

@Injectable()
export class OrdersService {
  private readonly orders: PaperOrder[] = [];
  private readonly idempotency = new Map<string, PaperOrder>();
  constructor(private readonly agents: AgentsService, private readonly office: OfficeService) {}

  list(): PaperOrder[] { return this.orders.slice(0, 100); }
  submit(proposal: OrderProposal): PaperOrder {
    const prior = this.idempotency.get(proposal.idempotencyKey);
    if (prior) return prior;
    let agentRiskBudgetUsd = 500;
    if (proposal.agentId) {
      const agent = this.agents.get(proposal.agentId);
      agentRiskBudgetUsd = agent.riskBudgetUsd;
      if (agent.status !== 'ACTIVE') throw new BadRequestException('Orders can only be submitted by an ACTIVE agent');
      if (agent.symbol !== proposal.symbol) throw new BadRequestException('Order symbol does not match the agent watch symbol');
    }
    if (proposal.side === 'SELL' && this.office.heldQuantity(proposal.symbol, proposal.agentId) < proposal.quantity) {
      throw new BadRequestException('Paper account does not hold enough units to sell; short selling is disabled');
    }
    const notional = calculateOrderNotional(proposal.quantity, proposal.limitPrice);
    const snapshot = this.office.getPortfolio();
    const dailyLossUsd = Math.max(0, snapshot.startingCash - snapshot.equity);
    const risk = evaluatePaperOrder(proposal, {
      killSwitchActive: this.office.isKillSwitchActive(), liveTradingEnabled: false,
      ordersToday: snapshot.ordersToday, dailyLossUsd,
    });
    if (notional > agentRiskBudgetUsd) {
      risk.approved = false;
      risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }
    const cash = snapshot.cash;
    if (proposal.side === 'BUY' && notional + notional * PAPER_FEE_RATE > cash) {
      risk.approved = false;
      risk.reasons.push('ORDER_NOTIONAL_LIMIT');
    }
    const createdAt = new Date().toISOString();
    if (!risk.approved) {
      const rejected: PaperOrder = { id: randomUUID(), proposal, status: 'REJECTED', mode: 'PAPER', notionalUsd: notional,
        feesUsd: 0, fillPrice: null, risk, createdAt };
      this.orders.unshift(rejected);
      this.idempotency.set(proposal.idempotencyKey, rejected);
      this.office.addEvent('ORDER_REJECTED', `Paper order rejected: ${risk.reasons.join(', ')}`, proposal.agentId);
      return rejected;
    }
    const fee = Math.round(notional * PAPER_FEE_RATE * 100) / 100;
    this.office.recordFill(proposal.symbol, proposal.agentId, proposal.side, proposal.quantity, proposal.limitPrice, fee);
    const filled: PaperOrder = { id: randomUUID(), proposal, status: 'FILLED', mode: 'PAPER', notionalUsd: notional,
      feesUsd: fee, fillPrice: proposal.limitPrice, risk, createdAt };
    this.orders.unshift(filled);
    this.idempotency.set(proposal.idempotencyKey, filled);
    this.office.addEvent('PAPER_FILL', `${proposal.side} ${proposal.quantity} ${proposal.symbol} filled in simulation at ${proposal.limitPrice}. Fee ${fee} USD.`, proposal.agentId);
    return filled;
  }
}

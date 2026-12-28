import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { AgentsService } from '../agents/agents.service';
import { OfficeService } from '../office/office.service';
import { PersistenceService } from '../persistence/persistence.service';
import { OrdersService } from './orders.service';

function setup() {
  const persistence = { load: async () => null, save: async () => undefined } as unknown as PersistenceService;
  const agents = new AgentsService(persistence);
  const office = new OfficeService(persistence);
  const orders = new OrdersService(agents, office, persistence);
  return { agents, office, orders };
}
const proposal = { agentId: 'agent-01', symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f12e' };

describe('paper order lifecycle', () => {
  it('risk checks then records a simulated fill and fee', () => {
    const { orders, office } = setup();
    const order = orders.submit(proposal);
    expect(order.status).toBe('FILLED');
    expect(order.mode).toBe('PAPER');
    expect(order.risk.approved).toBe(true);
    expect(order.feesUsd).toBe(0.05);
    expect(order.fillPrice).toBeGreaterThan(proposal.limitPrice);
    expect(office.heldQuantity('BTC/USD')).toBe(0.001);
    expect(office.heldQuantity('BTC/USD', 'agent-01')).toBe(0.001);
    expect(office.getPortfolio().ordersToday).toBe(1);
  });
  it('applies adverse execution pricing to sell fills', () => {
    const { orders, office } = setup();
    orders.submit(proposal);
    const sell = orders.submit({ ...proposal, side: 'SELL', quantity: 0.001, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f124' });
    expect(sell.status).toBe('FILLED');
    expect(sell.fillPrice).toBeLessThan(proposal.limitPrice);
    expect(office.heldQuantity('BTC/USD', 'agent-01')).toBe(0);
  });
  it('returns the original order for a repeated idempotency key', () => {
    const { orders, office } = setup();
    const first = orders.submit(proposal);
    const second = orders.submit(proposal);
    expect(second.id).toBe(first.id);
    expect(office.getPortfolio().ordersToday).toBe(1);
  });
  it('rejects an order when the global kill switch is active', () => {
    const { orders, office } = setup();
    office.activateKillSwitch();
    const order = orders.submit({ ...proposal, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f122' });
    expect(order.status).toBe('REJECTED');
    expect(order.risk.reasons).toContain('KILL_SWITCH_ACTIVE');
  });
  it('prevents selling more than the paper account owns', () => {
    const { orders } = setup();
    expect(() => orders.submit({ ...proposal, side: 'SELL', quantity: 1, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f123' })).toThrow(/does not hold enough/);
  });
  it('rejects orders from non-active agents', () => {
    const { orders, agents } = setup();
    agents.setStatus('agent-01', 'PAUSED');
    expect(() => orders.submit(proposal)).toThrow(/ACTIVE agent/);
  });
});

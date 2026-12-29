import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { AgentsService } from '../agents/agents.service';
import { AgentsRepository } from '../agents/agents.repository';
import { OfficeService } from '../office/office.service';
import { EventsRepository } from '../office/events.repository';
import { PersistenceService } from '../persistence/persistence.service';
import { OrdersService } from './orders.service';
import { TradingRepository } from './trading.repository';

function setup() {
  const persistence = { load: async () => null, save: async () => undefined, isEnabled: () => false } as unknown as PersistenceService;
  const agents = new AgentsService(persistence, new AgentsRepository(persistence));
  const office = new OfficeService(persistence, new EventsRepository(persistence));
  const repository = new TradingRepository(persistence);
  const orders = new OrdersService(agents, office, persistence, repository);
  return { agents, office, orders };
}
const proposal = { agentId: 'agent-01', symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f12e' };

describe('paper order lifecycle', () => {
  it('requires PostgreSQL for resting GTC paper orders', async () => {
    const { orders } = setup();
    await expect(orders.submit({ ...proposal, orderType: 'LIMIT', timeInForce: 'GTC' })).rejects.toThrow(/require PostgreSQL/);
  });
  it('risk checks then records a simulated fill and fee', async () => {
    const { orders, office } = setup();
    const order = await orders.submit(proposal);
    expect(order.status).toBe('FILLED');
    expect(order.mode).toBe('PAPER');
    expect(order.risk.approved).toBe(true);
    expect(order.feesUsd).toBe(0.05);
    expect(order.fillPrice).toBeGreaterThan(proposal.limitPrice);
    expect(office.heldQuantity('BTC/USD')).toBe(0.001);
    expect(office.heldQuantity('BTC/USD', 'agent-01')).toBe(0.001);
    expect(office.getPortfolio().ordersToday).toBe(1);
  });
  it('applies adverse execution pricing to sell fills', async () => {
    const { orders, office } = setup();
    await orders.submit(proposal);
    const sell = await orders.submit({ ...proposal, side: 'SELL', quantity: 0.001, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f124' });
    expect(sell.status).toBe('FILLED');
    expect(sell.fillPrice).toBeLessThan(proposal.limitPrice);
    expect(office.heldQuantity('BTC/USD', 'agent-01')).toBe(0);
  });
  it('returns the original order for a repeated idempotency key', async () => {
    const { orders, office } = setup();
    const first = await orders.submit(proposal);
    const second = await orders.submit(proposal);
    expect(second.id).toBe(first.id);
    expect(office.getPortfolio().ordersToday).toBe(1);
  });
  it('rejects an order when the global kill switch is active', async () => {
    const { orders, office } = setup();
    await office.activateKillSwitch();
    const order = await orders.submit({ ...proposal, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f122' });
    expect(order.status).toBe('REJECTED');
    expect(order.risk.reasons).toContain('KILL_SWITCH_ACTIVE');
  });
  it('prevents selling more than the paper account owns', async () => {
    const { orders } = setup();
    await expect(orders.submit({ ...proposal, side: 'SELL', quantity: 1, idempotencyKey: 'd2bb4db0-53d8-4d18-97a6-6ab4cb22f123' })).rejects.toThrow(/does not hold enough/);
  });
  it('rejects orders from non-active agents', async () => {
    const { orders, agents } = setup();
    await agents.setStatus('agent-01', 'PAUSED');
    await expect(orders.submit(proposal)).rejects.toThrow(/ACTIVE agent/);
  });
  it('isolates manual orders and idempotency keys across paper accounts', async () => {
    const { orders, office } = setup();
    const manual = {
      symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.001, limitPrice: 50000,
      idempotencyKey: 'same-key-in-independent-paper-accounts',
    };
    const accountA = await orders.submit(manual, 'paper-a');
    const accountB = await orders.submit(manual, 'paper-b');

    expect(accountA.id).not.toBe(accountB.id);
    expect(orders.list('paper-a')).toHaveLength(1);
    expect(orders.list('paper-b')).toHaveLength(1);
    expect(office.getPortfolio('paper-a').ordersToday).toBe(1);
    expect(office.getPortfolio('paper-b').ordersToday).toBe(1);
    expect(office.getPortfolio('default-paper').ordersToday).toBe(0);
  });

});

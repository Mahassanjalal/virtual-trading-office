import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { OfficeService } from './office.service';
import { EventsRepository } from './events.repository';
import { PersistenceService } from '../persistence/persistence.service';

function createOffice() {
  const persistence = {
    isEnabled: () => false,
    load: async () => null,
    save: async () => undefined,
  } as unknown as PersistenceService;
  const events = new EventsRepository(persistence);
  return new OfficeService(persistence, events);
}

describe('account-isolated office state', () => {
  it('keeps positions, cash and realized metrics separate between accounts', async () => {
    const office = createOffice();
    await office.onModuleInit();

    office.recordCommittedFill('BTC/USD', 'agent-a', 'BUY', 0.01, 50000, 0.5, true, 'paper-a');
    office.recordCommittedFill('BTC/USD', 'agent-b', 'BUY', 0.02, 50000, 1, true, 'paper-b');

    expect(office.heldQuantity('BTC/USD', 'agent-a', 'paper-a')).toBe(0.01);
    expect(office.heldQuantity('BTC/USD', 'agent-a', 'paper-b')).toBe(0);
    expect(office.heldQuantity('BTC/USD', 'agent-b', 'paper-b')).toBe(0.02);
    expect(office.getPortfolio('paper-a').cash).toBe(9499.5);
    expect(office.getPortfolio('paper-b').cash).toBe(8999);
    expect(office.getPortfolio('default-paper').cash).toBe(10000);
  });

  it('isolates kill switches by account', async () => {
    const office = createOffice();
    await office.onModuleInit();

    await office.activateKillSwitch('paper-a');

    expect(office.isKillSwitchActive('paper-a')).toBe(true);
    expect(office.isKillSwitchActive('paper-b')).toBe(false);
    expect(office.isKillSwitchActive('default-paper')).toBe(false);
  });

  it('keeps event streams scoped to their account', async () => {
    const office = createOffice();
    await office.onModuleInit();

    office.addEvent('ACCOUNT_A_EVENT', 'private event A', undefined, 'paper-a');
    office.addEvent('ACCOUNT_B_EVENT', 'private event B', undefined, 'paper-b');

    expect((await office.listEvents('paper-a')).map(event => event.type)).toEqual(['ACCOUNT_A_EVENT']);
    expect((await office.listEvents('paper-b')).map(event => event.type)).toEqual(['ACCOUNT_B_EVENT']);
    expect(await office.listEvents('default-paper')).toEqual([]);
  });
});

import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';
import { TradingRepository } from './trading.repository';

const enabled = Boolean(process.env.DATABASE_URL);
const accountIds: string[] = [];
let persistence: PersistenceService | undefined;
let repository: TradingRepository | undefined;
function db(): PersistenceService { if (!persistence) throw new Error('PostgreSQL test fixture is not initialized.'); return persistence; }
function trading(): TradingRepository { if (!repository) throw new Error('Trading repository fixture is not initialized.'); return repository; }

async function createAccount(startingCash = 10000): Promise<string> {
  const accountId = `it-${randomUUID()}`;
  await db().transaction(async client => {
    await client.query(`INSERT INTO vto_accounts(account_id,mode,currency) VALUES($1,'PAPER','USD')`, [accountId]);
    await client.query(
      'INSERT INTO vto_account_balances(account_id,starting_cash_usd,cash_usd) VALUES($1,$2,$2)',
      [accountId,startingCash],
    );
  });
  accountIds.push(accountId);
  return accountId;
}

function orderInput(accountId: string, idempotencyKey: string, notional = 100): Parameters<TradingRepository['submitPaperOrder']>[0] {
  return {
    accountId,
    proposal: {
      symbol: 'BTC/USD', side: 'BUY', quantity: notional / 10000,
      limitPrice: 10000, idempotencyKey,
    },
    risk: { approved: true, reasons: [], checkedAt: new Date().toISOString() },
    fillPrice: 10000,
    notionalUsd: notional,
    feeUsd: 0,
  };
}

describe.skipIf(!enabled)('PostgreSQL account isolation and concurrency', () => {
  beforeAll(async () => {
    persistence = new PersistenceService();
    await persistence.onModuleInit();
    repository = new TradingRepository(persistence);
  });

  afterAll(async () => {
    if (persistence?.isEnabled() && accountIds.length) {
      await db().transaction(async client => {
        await client.query('DELETE FROM vto_ledger_entries WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_order_fills WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_events WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_orders WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_positions WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_audit_logs WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_strategy_proposals WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_memberships WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_agents WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_balances WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_accounts WHERE account_id=ANY($1::text[])', [accountIds]);
      });
    }
    await persistence?.onModuleDestroy();
  });

  it('isolates orders, idempotency keys, balances and positions between accounts', async () => {
    const accountA = await createAccount();
    const accountB = await createAccount();
    const sharedKey = `same-key-${randomUUID()}`;

    const [a, b] = await Promise.all([
      trading().submitPaperOrder(orderInput(accountA, sharedKey)),
      trading().submitPaperOrder(orderInput(accountB, sharedKey)),
    ]);

    expect(a.committed).toBe(true);
    expect(b.committed).toBe(true);
    expect(a.order.id).not.toBe(b.order.id);
    expect((await trading().listOrders(20, accountA)).map(order => order.id)).toEqual([a.order.id]);
    expect((await trading().listOrders(20, accountB)).map(order => order.id)).toEqual([b.order.id]);

    const balances = await db().transaction(client => client.query<{account_id:string;cash_usd:string}>(
      'SELECT account_id,cash_usd::text FROM vto_account_balances WHERE account_id=ANY($1::text[]) ORDER BY account_id',
      [[accountA,accountB]],
    ));
    expect(balances.rows).toHaveLength(2);
    expect(balances.rows.every(row => Number(row.cash_usd) === 9900)).toBe(true);

    const positions = await db().transaction(client => client.query<{account_id:string;quantity:string}>(
      'SELECT account_id,quantity::text FROM vto_positions WHERE account_id=ANY($1::text[]) ORDER BY account_id',
      [[accountA,accountB]],
    ));
    expect(positions.rows).toHaveLength(2);
    expect(positions.rows.every(row => Number(row.quantity) === 0.01)).toBe(true);
  });

  it('serializes concurrent submissions against one account cash balance', async () => {
    const accountId = await createAccount(10000);
    const [first, second] = await Promise.all([
      trading().submitPaperOrder(orderInput(accountId, `concurrent-a-${randomUUID()}`, 6000)),
      trading().submitPaperOrder(orderInput(accountId, `concurrent-b-${randomUUID()}`, 6000)),
    ]);
    expect([first.order.status, second.order.status].sort()).toEqual(['FILLED','REJECTED']);
    const balance = await db().transaction(client => client.query<{cash_usd:string}>(
      'SELECT cash_usd::text FROM vto_account_balances WHERE account_id=$1', [accountId],
    ));
    expect(Number(balance.rows[0].cash_usd)).toBe(4000);
  });

  it('keeps kill-switch enforcement isolated to the selected account', async () => {
    const accountA = await createAccount();
    const accountB = await createAccount();
    await db().transaction(client => client.query(
      'UPDATE vto_account_balances SET kill_switch_active=TRUE WHERE account_id=$1', [accountA],
    ));

    const [blocked, allowed] = await Promise.all([
      trading().submitPaperOrder(orderInput(accountA, `kill-a-${randomUUID()}`)),
      trading().submitPaperOrder(orderInput(accountB, `kill-b-${randomUUID()}`)),
    ]);

    expect(blocked.order.status).toBe('REJECTED');
    expect(blocked.order.risk.reasons).toContain('KILL_SWITCH_ACTIVE');
    expect(allowed.order.status).toBe('FILLED');
    const balances = await db().transaction(client => client.query<{account_id:string;cash_usd:string}>(
      'SELECT account_id,cash_usd::text FROM vto_account_balances WHERE account_id=ANY($1::text[])',
      [[accountA,accountB]],
    ));
    expect(Number(balances.rows.find(row => row.account_id === accountA)?.cash_usd)).toBe(10000);
    expect(Number(balances.rows.find(row => row.account_id === accountB)?.cash_usd)).toBe(9900);
  });

  it('serializes a partial fill racing with cancellation without overfilling', async () => {
    const accountId = await createAccount();
    const proposal = {
      symbol: 'BTC/USD', side: 'BUY' as const, quantity: 0.01, limitPrice: 10000,
      orderType: 'LIMIT' as const, timeInForce: 'GTC' as const,
      idempotencyKey: `fill-cancel-race-${randomUUID()}`,
    };
    const risk = { approved: true, reasons: [], checkedAt: new Date().toISOString() };
    const submitted = await trading().submitPendingOrder({ accountId, proposal, risk });
    const orderId = submitted.order.id;

    await Promise.allSettled([
      trading().applyPaperFill(orderId,0.005,9900,0,accountId),
      trading().cancelOpenOrder(orderId,'integration fill/cancel race',accountId),
    ]);

    const order = await db().transaction(client => client.query<{status:string;filled_quantity:string}>(
      'SELECT status,filled_quantity::text FROM vto_orders WHERE account_id=$1 AND order_id=$2',
      [accountId,orderId],
    ));
    const fills = await db().transaction(client => client.query<{quantity:string}>(
      'SELECT quantity::text FROM vto_order_fills WHERE account_id=$1 AND order_id=$2',
      [accountId,orderId],
    ));
    expect(order.rows[0].status).toBe('CANCELLED');
    expect(Number(order.rows[0].filled_quantity)).toBeGreaterThanOrEqual(0);
    expect(Number(order.rows[0].filled_quantity)).toBeLessThanOrEqual(0.005);
    expect(fills.rows.reduce((sum,row)=>sum+Number(row.quantity),0)).toBe(Number(order.rows[0].filled_quantity));
  });
});

import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';
import { TradingRepository } from './trading.repository';
import { AgentsRepository } from '../agents/agents.repository';
import { AgentsService } from '../agents/agents.service';
import { EventsRepository } from '../office/events.repository';
import { OfficeService } from '../office/office.service';
import { RiskRepository } from '../risk/risk.repository';
import { RiskService } from '../risk/risk.service';
import { validateRiskPolicyValues, type AccountRiskPolicyInput } from '../risk/risk-policy';
import type { MarketDataService } from '../market/market-data.service';
import { OrdersService } from './orders.service';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';

const enabled = Boolean(process.env.DATABASE_URL);
const accountIds: string[] = [];
let persistence: PersistenceService | undefined;
let repository: TradingRepository | undefined;
let riskRepository: RiskRepository | undefined;
let office: OfficeService | undefined;
function db(): PersistenceService { if (!persistence) throw new Error('PostgreSQL test fixture is not initialized.'); return persistence; }
function trading(): TradingRepository { if (!repository) throw new Error('Trading repository fixture is not initialized.'); return repository; }
function risk(): RiskRepository { if (!riskRepository) throw new Error('Risk repository fixture is not initialized.'); return riskRepository; }
function officeService(): OfficeService { if (!office) throw new Error('Office fixture is not initialized.'); return office; }

async function createAccount(startingCash = 10000, policy?: Partial<AccountRiskPolicyInput>): Promise<string> {
  const accountId = `it-${randomUUID()}`;
  await db().transaction(async client => {
    await client.query(`INSERT INTO vto_accounts(account_id,mode,currency) VALUES($1,'PAPER','USD')`, [accountId]);
    await client.query(
      'INSERT INTO vto_account_balances(account_id,starting_cash_usd,cash_usd) VALUES($1,$2,$2)',
      [accountId, startingCash],
    );
  });
  accountIds.push(accountId);
  if (policy) await risk().update(accountId, validateRiskPolicyValues(policy));
  return accountId;
}

function orderInput(accountId: string, idempotencyKey: string, notional = 100): Parameters<TradingRepository['submitPaperOrder']>[0] {
  return {
    accountId,
    proposal: {
      symbol: 'BTC/USD', side: 'BUY', quantity: notional / 10000,
      limitPrice: 10000, idempotencyKey,
    },
    fillPrice: 10000,
    notionalUsd: notional,
    feeUsd: 0,
    runtime: { marketDataFresh: true, executionErrorsInWindow: 0 },
  };
}

function pendingBuyInput(accountId: string, idempotencyKey: string, quantity = 0.01, limitPrice = 10000) {
  return {
    accountId,
    proposal: {
      symbol: 'BTC/USD', side: 'BUY' as const, quantity, limitPrice,
      orderType: 'LIMIT' as const, timeInForce: 'GTC' as const, idempotencyKey,
    },
    runtime: { marketDataFresh: true, executionErrorsInWindow: 0 },
  };
}

async function orderState(accountId: string, orderId: string) {
  const order = await db().transaction(client => client.query<{ status: string; filled_quantity: string; risk_decision: { reasons: string[] } }>(
    'SELECT status,filled_quantity::text,risk_decision FROM vto_orders WHERE account_id=$1 AND order_id=$2',
    [accountId, orderId],
  ));
  const fills = await db().transaction(client => client.query<{ quantity: string }>(
    'SELECT quantity::text FROM vto_order_fills WHERE account_id=$1 AND order_id=$2', [accountId, orderId],
  ));
  return {
    status: order.rows[0]?.status,
    filledQuantity: Number(order.rows[0]?.filled_quantity ?? 0),
    reasons: order.rows[0]?.risk_decision?.reasons ?? [],
    fillQuantity: fills.rows.reduce((sum, row) => sum + Number(row.quantity), 0),
  };
}

describe.skipIf(!enabled)('PostgreSQL account isolation and concurrency', () => {
  beforeAll(async () => {
    persistence = new PersistenceService();
    await persistence.onModuleInit();
    riskRepository = new RiskRepository(persistence);
    repository = new TradingRepository(persistence, riskRepository);
    office = new OfficeService(persistence, new EventsRepository(persistence));
    await office.onModuleInit();
  });

  afterAll(async () => {
    if (persistence?.isEnabled() && accountIds.length) {
      await db().transaction(async client => {
        // Audit rows are append-only by trigger. Test cleanup runs with replica
        // triggers disabled (superuser test role) so the throwaway accounts can be removed.
        await client.query("SET LOCAL session_replication_role = 'replica'");
        await client.query('DELETE FROM vto_agent_decisions WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_breaker_events WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_breakers WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_automation_state WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_ledger_entries WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_order_fills WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_events WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_orders WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_positions WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_audit_logs WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_strategy_proposals WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_memberships WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_users WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_agents WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_risk_policies WHERE account_id=ANY($1::text[])', [accountIds]);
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
    const accountId = await createAccount(10000, {
      maxOrderNotionalUsd: 7000, maxSymbolExposureUsd: 20000, maxPortfolioExposureUsd: 20000,
      dailyLossLimitUsd: 5000, maxDailyDrawdownPct: 90,
    });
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

  it('persists an editable per-account risk policy and enforces it inside the submit transaction', async () => {
    const accountA = await createAccount();
    const accountB = await createAccount();
    const updated = await risk().update(accountA, validateRiskPolicyValues({
      maxOrderNotionalUsd: 50, maxOrdersPerDay: 10, dailyLossLimitUsd: 200,
      maxSymbolExposureUsd: 1000, maxPortfolioExposureUsd: 2000, maxAgentExposureUsd: 250,
      maxDailyDrawdownPct: 5, maxOrdersInWindow: 5, orderRateWindowMs: 60000,
      maxExecutionErrorsInWindow: 2, executionErrorWindowMs: 60000,
    }));
    expect(updated.maxOrderNotionalUsd).toBe(50);
    expect(updated.version).toBe(1);
    const stored = await risk().get(accountA);
    expect(stored).toMatchObject({ accountId: accountA, maxOrderNotionalUsd: 50, maxOrdersPerDay: 10, version: 1 });

    const sharedKey = `policy-enforced-${randomUUID()}`;
    const [blocked, allowed] = await Promise.all([
      trading().submitPaperOrder(orderInput(accountA, sharedKey, 100)),
      trading().submitPaperOrder(orderInput(accountB, sharedKey, 100)),
    ]);
    expect(blocked.order.status).toBe('REJECTED');
    expect(blocked.order.risk.reasons).toContain('ORDER_NOTIONAL_LIMIT');
    expect(allowed.order.status).toBe('FILLED');

    const second = await risk().update(accountA, validateRiskPolicyValues({ ...stored, maxOrderNotionalUsd: 150 }));
    expect(second.version).toBe(2);
    const nowAllowed = await trading().submitPaperOrder(orderInput(accountA, `policy-raised-${randomUUID()}`, 100));
    expect(nowAllowed.order.status).toBe('FILLED');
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

  it('reconciles normalized orders, fills, ledger, cash and positions and detects drift', async () => {
    const accountId = await createAccount();
    const submitted = await trading().submitPaperOrder(orderInput(accountId, `reconcile-${randomUUID()}`, 100));
    expect(submitted.order.status).toBe('FILLED');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);

    await db().transaction(client => client.query(
      'UPDATE vto_account_balances SET cash_usd=cash_usd+5 WHERE account_id=$1', [accountId],
    ));
    const drifted = await trading().reconcileAccount(accountId);
    expect(drifted.reconciled).toBe(false);
    expect(drifted.issues.map(issue => issue.code)).toContain('LEDGER_CASH_MISMATCH');
  });

  it('fails closed in OrdersService.submit when persisted reconciliation detects drift', async () => {
    const accountId = await createAccount();
    const agents = new AgentsService(db(), new AgentsRepository(db()));
    const orders = new OrdersService(
      agents, officeService(), db(), trading(),
      { isFresh: () => true, getPrice: () => 10000 } as unknown as MarketDataService,
      new RiskService(risk(), officeService()),
    );
    await db().transaction(client => client.query(
      'UPDATE vto_account_balances SET cash_usd=cash_usd+5 WHERE account_id=$1', [accountId],
    ));

    await expect(orders.submit({
      symbol: 'BTC/USD', side: 'BUY', quantity: 0.01, limitPrice: 10000, idempotencyKey: randomUUID(),
    }, accountId)).rejects.toThrow(/reconciliation found .* ledger issue/);

    const count = await db().transaction(client => client.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM vto_orders WHERE account_id=$1', [accountId],
    ));
    expect(count.rows[0].count).toBe(0);
  });

  it('serializes a partial fill racing with cancellation without overfilling', async () => {
    const accountId = await createAccount();
    const submitted = await trading().submitPendingOrder(pendingBuyInput(accountId, `fill-cancel-race-${randomUUID()}`));
    const orderId = submitted.id;

    await Promise.allSettled([
      trading().applyPaperFill(orderId,0.005,9900,0,accountId),
      trading().cancelOpenOrder(orderId,'integration fill/cancel race',accountId),
    ]);

    const state = await orderState(accountId, orderId);
    expect(state.status).toBe('CANCELLED');
    expect(state.filledQuantity).toBeGreaterThanOrEqual(0);
    expect(state.filledQuantity).toBeLessThanOrEqual(0.005);
    expect(state.fillQuantity).toBe(state.filledQuantity);
  });

  it('re-evaluates the locked policy inside the fill transaction and blocks an over-limit fill', async () => {
    const accountId = await createAccount();
    const submitted = await trading().submitPendingOrder(pendingBuyInput(accountId, `fill-policy-${randomUUID()}`));
    expect(submitted.status).toBe('PENDING');

    // Lower the symbol exposure limit below the fill notional (0.005 * 10000 = 50 USD).
    await risk().update(accountId, validateRiskPolicyValues({ maxSymbolExposureUsd: 40, maxPortfolioExposureUsd: 40 }));
    await expect(trading().applyPaperFill(submitted.id, 0.005, 10000, 0, accountId))
      .rejects.toThrow(/SYMBOL_EXPOSURE_LIMIT/);

    const blocked = await orderState(accountId, submitted.id);
    expect(blocked.status).toBe('PENDING');
    expect(blocked.fillQuantity).toBe(0);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);

    // Raising the limit again allows the same fill through, and the decision is stored.
    await risk().update(accountId, validateRiskPolicyValues({}));
    const filled = await trading().applyPaperFill(submitted.id, 0.005, 10000, 0, accountId);
    expect(filled.status).toBe('PARTIALLY_FILLED');
    const state = await orderState(accountId, submitted.id);
    expect(state.fillQuantity).toBe(0.005);
    expect(state.reasons).toEqual([]);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('blocks a fill deterministically when the kill switch flips after the order was accepted', async () => {
    const accountId = await createAccount();
    const submitted = await trading().submitPendingOrder(pendingBuyInput(accountId, `fill-kill-flip-${randomUUID()}`));

    await db().transaction(client => client.query(
      'UPDATE vto_account_balances SET kill_switch_active=TRUE WHERE account_id=$1', [accountId],
    ));
    await expect(trading().applyPaperFill(submitted.id, 0.005, 10000, 0, accountId))
      .rejects.toThrow(/kill switch/);

    const state = await orderState(accountId, submitted.id);
    expect(state.fillQuantity).toBe(0);
    expect(state.status).toBe('PENDING');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('keeps ledger and order state consistent when a pending fill races a kill switch activation', async () => {
    const accountId = await createAccount();
    const submitted = await trading().submitPendingOrder(pendingBuyInput(accountId, `fill-kill-race-${randomUUID()}`));

    const [fillResult, killResult] = await Promise.allSettled([
      trading().applyPaperFill(submitted.id, 0.01, 9900, 0, accountId),
      officeService().activateKillSwitch(accountId),
    ]);
    expect(killResult.status).toBe('fulfilled');

    const state = await orderState(accountId, submitted.id);
    const balance = await db().transaction(client => client.query<{ kill_switch_active: boolean; cash_usd: string }>(
      'SELECT kill_switch_active,cash_usd::text FROM vto_account_balances WHERE account_id=$1', [accountId],
    ));
    expect(balance.rows[0].kill_switch_active).toBe(true);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
    expect(state.fillQuantity).toBe(state.filledQuantity);

    if (fillResult.status === 'fulfilled') {
      // Fill committed before the kill switch. The filled order must not be cancelled.
      expect(state.status).toBe('FILLED');
      expect(state.fillQuantity).toBe(0.01);
      expect(Number(balance.rows[0].cash_usd)).toBeCloseTo(10000 - 0.01 * 9900, 6);
    } else {
      // Kill switch committed first. No fill, no ledger change, order cancelled.
      expect(fillResult.reason).toBeInstanceOf(Error);
      expect(String(fillResult.reason)).toMatch(/kill switch/);
      expect(state.fillQuantity).toBe(0);
      expect(state.status).toBe('CANCELLED');
      expect(Number(balance.rows[0].cash_usd)).toBe(10000);
    }

    const afterSwitch = await trading().submitPaperOrder(orderInput(accountId, `after-kill-${randomUUID()}`, 50));
    expect(afterSwitch.order.status).toBe('REJECTED');
    expect(afterSwitch.order.risk.reasons).toContain('KILL_SWITCH_ACTIVE');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('rejects or fills atomically when a submit races a kill switch activation', async () => {
    const accountId = await createAccount();
    const [submitResult, killResult] = await Promise.allSettled([
      trading().submitPaperOrder(orderInput(accountId, `submit-kill-race-${randomUUID()}`, 100)),
      officeService().activateKillSwitch(accountId),
    ]);
    expect(killResult.status).toBe('fulfilled');
    expect(submitResult.status).toBe('fulfilled');
    const order = submitResult.status === 'fulfilled' ? submitResult.value.order : undefined;
    if (!order) throw new Error('Submit promise did not resolve with an order.');
    expect(['FILLED', 'REJECTED']).toContain(order.status);
    if (order.status === 'REJECTED') {
      expect(order.risk.reasons).toContain('KILL_SWITCH_ACTIVE');
      const balance = await db().transaction(client => client.query<{ cash_usd: string }>(
        'SELECT cash_usd::text FROM vto_account_balances WHERE account_id=$1', [accountId],
      ));
      expect(Number(balance.rows[0].cash_usd)).toBe(10000);
    }
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  function ordersService(marketPrice = 10000): OrdersService {
    const agents = new AgentsService(db(), new AgentsRepository(db()));
    const market = {
      isFresh: () => true, getPrice: () => marketPrice,
      getSnapshot: () => ({ source: 'SIMULATED', status: 'RUNNING', tickIntervalMs: 5000, quotes: [], lastUpdatedAt: new Date().toISOString() }),
    } as unknown as MarketDataService;
    const riskService = new RiskService(risk(), officeService());
    return new OrdersService(agents, officeService(), db(), trading(), market, riskService);
  }

  it('persists a breaker trip and blocks submit and fill until an operator resets it', async () => {
    const accountId = await createAccount();
    const pending = await trading().submitPendingOrder(pendingBuyInput(accountId, `breaker-pending-${randomUUID()}`));
    expect(pending.status).toBe('PENDING');

    const tripped = await risk().trip(accountId, ['DRAWDOWN'], { reason: 'Risk reasons: DRAWDOWN_LIMIT', orderId: 'order-x' });
    expect(tripped).toEqual(['DRAWDOWN']);
    expect(await risk().trip(accountId, ['DRAWDOWN'], { reason: 'repeat' })).toEqual([]);

    const blocked = await trading().submitPaperOrder(orderInput(accountId, `breaker-submit-${randomUUID()}`, 50));
    expect(blocked.order.status).toBe('REJECTED');
    expect(blocked.order.risk.reasons).toContain('PERSISTED_BREAKER_ACTIVE');
    await expect(trading().applyPaperFill(pending.id, 0.005, 10000, 0, accountId)).rejects.toThrow(/PERSISTED_BREAKER_ACTIVE/);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);

    const view = await risk().listBreakers(accountId);
    expect(view.breakers.find(item => item.breaker === 'DRAWDOWN')?.active).toBe(true);
    expect(view.history[0]).toMatchObject({ breaker: 'DRAWDOWN', action: 'TRIPPED' });

    const resetActorId = randomUUID();
    await db().transaction(client => client.query(
      `INSERT INTO vto_users(user_id,account_id,email,password_hash,role) VALUES($1,$2,$3,'test-hash','OWNER')`,
      [resetActorId, accountId, `reset-${resetActorId}@test.local`],
    ));
    await risk().resetBreaker(accountId, 'DRAWDOWN', resetActorId);
    const afterReset = await risk().listBreakers(accountId);
    expect(afterReset.breakers.find(item => item.breaker === 'DRAWDOWN')?.active).toBe(false);
    expect(afterReset.history[0]).toMatchObject({ breaker: 'DRAWDOWN', action: 'RESET' });

    const allowed = await trading().submitPaperOrder(orderInput(accountId, `breaker-after-reset-${randomUUID()}`, 50));
    expect(allowed.order.status).toBe('FILLED');
    const filled = await trading().applyPaperFill(pending.id, 0.005, 10000, 0, accountId);
    expect(filled.status).toBe('PARTIALLY_FILLED');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('trips a persisted breaker from a rejected order and keeps blocking after the policy is loosened', async () => {
    const accountId = await createAccount(1000, {
      maxOrderNotionalUsd: 500, maxSymbolExposureUsd: 5000, maxPortfolioExposureUsd: 5000,
      dailyLossLimitUsd: 5, maxDailyDrawdownPct: 50, maxOrdersInWindow: 50,
    });
    const orders = ordersService();
    const buy = await orders.submit({
      symbol: 'BTC/USD', side: 'BUY', quantity: 0.05, limitPrice: 10000, idempotencyKey: `loss-buy-${randomUUID()}`,
    }, accountId, { actorUserId: undefined });
    expect(buy.status).toBe('FILLED');

    // Mark price drops: 0.05 BTC bought at 10040 costs about 1003: cash ~ -3, equity at mark 8000 is ~397 -> large loss.
    const ordersAtLowerMark = ordersService(8000);
    const rejected = await ordersAtLowerMark.submit({
      symbol: 'BTC/USD', side: 'BUY', quantity: 0.001, limitPrice: 8000, idempotencyKey: `loss-second-${randomUUID()}`,
    }, accountId);
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.risk.reasons).toContain('DAILY_LOSS_LIMIT');

    const view = await risk().listBreakers(accountId);
    expect(view.breakers.some(item => item.active)).toBe(true);

    await risk().update(accountId, validateRiskPolicyValues({
      maxOrderNotionalUsd: 500, maxSymbolExposureUsd: 5000, maxPortfolioExposureUsd: 5000,
      dailyLossLimitUsd: 500, maxDailyDrawdownPct: 90, maxOrdersInWindow: 50,
    }));
    const stillBlocked = await ordersService(8000).submit({
      symbol: 'BTC/USD', side: 'BUY', quantity: 0.001, limitPrice: 8000, idempotencyKey: `loss-third-${randomUUID()}`,
    }, accountId);
    expect(stillBlocked.status).toBe('REJECTED');
    expect(stillBlocked.risk.reasons).toContain('PERSISTED_BREAKER_ACTIVE');
  });

  it('rejects automation orders and fills whose run generation was invalidated by stop', async () => {
    const accountId = await createAccount();
    await db().transaction(client => client.query(
      `INSERT INTO vto_automation_state(account_id,running,run_generation) VALUES($1,TRUE,1)`, [accountId],
    ));
    const first = await trading().submitPaperOrder({ ...orderInput(accountId, `auto-ok-${randomUUID()}`, 50), automation: { runGeneration: 1 } });
    expect(first.order.status).toBe('FILLED');

    const pending = await trading().submitPendingOrder({ ...pendingBuyInput(accountId, `auto-pending-${randomUUID()}`), automation: { runGeneration: 1 } });
    expect(pending.status).toBe('PENDING');

    // Simulated runner stop: same row, generation incremented, running=false.
    await db().transaction(client => client.query(
      'UPDATE vto_automation_state SET running=FALSE,run_generation=run_generation+1 WHERE account_id=$1', [accountId],
    ));
    const stale = await trading().submitPaperOrder({ ...orderInput(accountId, `auto-stale-${randomUUID()}`, 50), automation: { runGeneration: 1 } });
    expect(stale.order.status).toBe('REJECTED');
    expect(stale.order.risk.reasons).toContain('AUTOMATION_STOPPED');
    await expect(trading().applyPaperFill(pending.id, 0.005, 10000, 0, accountId, undefined, { runGeneration: 1 }))
      .rejects.toThrow(/AUTOMATION_STOPPED/);
    const state = await orderState(accountId, pending.id);
    expect(state.fillQuantity).toBe(0);

    // A new run (generation 3) is accepted and can fill the resting order.
    await db().transaction(client => client.query(
      'UPDATE vto_automation_state SET running=TRUE,run_generation=3 WHERE account_id=$1', [accountId],
    ));
    const fresh = await trading().submitPaperOrder({ ...orderInput(accountId, `auto-fresh-${randomUUID()}`, 50), automation: { runGeneration: 3 } });
    expect(fresh.order.status).toBe('FILLED');
    const filled = await trading().applyPaperFill(pending.id, 0.005, 10000, 0, accountId, undefined, { runGeneration: 3 });
    expect(filled.status).toBe('PARTIALLY_FILLED');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('serializes two concurrent sells so the account never oversells', async () => {
    const accountId = await createAccount();
    const bought = await trading().submitPaperOrder(orderInput(accountId, `sell-setup-${randomUUID()}`, 100));
    expect(bought.order.status).toBe('FILLED');
    const sell = (key: string) => ({
      accountId,
      proposal: { symbol: 'BTC/USD', side: 'SELL' as const, quantity: 0.01, limitPrice: 10000, idempotencyKey: key },
      fillPrice: 10000, notionalUsd: 100, feeUsd: 0,
      runtime: { marketDataFresh: true, executionErrorsInWindow: 0 },
    });
    const [a, b] = await Promise.all([
      trading().submitPaperOrder(sell(`sell-race-a-${randomUUID()}`)),
      trading().submitPaperOrder(sell(`sell-race-b-${randomUUID()}`)),
    ]);
    expect([a.order.status, b.order.status].sort()).toEqual(['FILLED', 'REJECTED']);
    const positions = await db().transaction(client => client.query<{ quantity: string }>(
      'SELECT quantity::text FROM vto_positions WHERE account_id=$1', [accountId],
    ));
    expect(positions.rows).toHaveLength(0);
    const balance = await db().transaction(client => client.query<{ cash_usd: string }>(
      'SELECT cash_usd::text FROM vto_account_balances WHERE account_id=$1', [accountId],
    ));
    expect(Number(balance.rows[0].cash_usd)).toBe(10000);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('reserves position quantity for competing resting sell orders', async () => {
    const accountId = await createAccount();
    await trading().submitPaperOrder(orderInput(accountId, `psell-setup-${randomUUID()}`, 100));
    const restingSell = (key: string) => ({
      accountId,
      proposal: { symbol: 'BTC/USD', side: 'SELL' as const, quantity: 0.01, limitPrice: 11000, orderType: 'LIMIT' as const, timeInForce: 'GTC' as const, idempotencyKey: key },
      runtime: { marketDataFresh: true, executionErrorsInWindow: 0 },
    });
    const [first, second] = await Promise.all([
      trading().submitPendingOrder(restingSell(`psell-a-${randomUUID()}`)),
      trading().submitPendingOrder(restingSell(`psell-b-${randomUUID()}`)),
    ]);
    expect([first.status, second.status].sort()).toEqual(['PENDING', 'REJECTED']);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('fails closed inside the locked order transaction when membership is revoked concurrently', async () => {
    const accountId = await createAccount();
    const ownerId = randomUUID();
    const memberId = randomUUID();
    await db().transaction(async client => {
      await client.query(
        `INSERT INTO vto_users(user_id,account_id,email,password_hash,role) VALUES($1,$2,$3,'test-hash','OWNER')`,
        [ownerId, accountId, `owner-${ownerId}@test.local`],
      );
      await client.query(
        `INSERT INTO vto_users(user_id,account_id,email,password_hash,role) VALUES($1,$2,$3,'test-hash','OPERATOR')`,
        [memberId, accountId, `member-${memberId}@test.local`],
      );
      await client.query(`INSERT INTO vto_account_memberships(account_id,user_id,role) VALUES($1,$2,'OWNER')`, [accountId, ownerId]);
      await client.query(`INSERT INTO vto_account_memberships(account_id,user_id,role) VALUES($1,$2,'OPERATOR')`, [accountId, memberId]);
    });
    const owner: AuthenticatedUser = { userId: ownerId, accountId, email: `owner-${ownerId}@test.local`, role: 'OWNER' };
    const auth = new AuthService(db());

    const [submitResult, revokeResult] = await Promise.allSettled([
      trading().submitPaperOrder({ ...orderInput(accountId, `member-race-${randomUUID()}`, 50), actorUserId: memberId }),
      auth.removeAccountMember(owner, memberId),
    ]);
    expect(revokeResult.status).toBe('fulfilled');
    expect(submitResult.status).toBe('fulfilled');
    const order = submitResult.status === 'fulfilled' ? submitResult.value.order : undefined;
    if (!order) throw new Error('Submit promise did not resolve with an order.');
    expect(['FILLED', 'REJECTED']).toContain(order.status);
    if (order.status === 'REJECTED') expect(order.risk.reasons).toContain('MEMBERSHIP_REVOKED');

    // After revocation commits, the removed member's next order is rejected and writes no ledger entry.
    const before = await db().transaction(client => client.query<{ cash_usd: string; orders: number }>(
      `SELECT b.cash_usd::text AS cash_usd, (SELECT COUNT(*)::int FROM vto_orders o WHERE o.account_id=b.account_id) AS orders
       FROM vto_account_balances b WHERE b.account_id=$1`, [accountId],
    ));
    const afterRevoke = await trading().submitPaperOrder({ ...orderInput(accountId, `member-after-${randomUUID()}`, 50), actorUserId: memberId });
    expect(afterRevoke.order.status).toBe('REJECTED');
    expect(afterRevoke.order.risk.reasons).toContain('MEMBERSHIP_REVOKED');
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
    const pendingAfterRevoke = await trading().submitPendingOrder({ ...pendingBuyInput(accountId, `member-pending-${randomUUID()}`), actorUserId: memberId });
    expect(pendingAfterRevoke.status).toBe('REJECTED');
    expect(pendingAfterRevoke.risk.reasons).toContain('MEMBERSHIP_REVOKED');
    expect(before.rows[0].orders).toBeGreaterThanOrEqual(1);
  });

  it('matches resting orders against the simulated book in partial slices and fills over cycles', async () => {
    const accountId = await createAccount(10000, { maxOrderNotionalUsd: 600, maxSymbolExposureUsd: 5000 });
    const submitted = await trading().submitPendingOrder({
      accountId,
      proposal: { symbol: 'BTC/USD', side: 'BUY', quantity: 0.05, limitPrice: 10000, orderType: 'LIMIT', timeInForce: 'GTC', idempotencyKey: `book-${randomUUID()}` },
      runtime: { marketDataFresh: true, executionErrorsInWindow: 0 },
    });
    expect(submitted.status).toBe('PENDING');
    const orders = ordersService(9900);
    await orders.refresh(accountId);
    const firstFills = await orders.matchOpenOrders(() => 9900, accountId);
    expect(firstFills).toBe(1);
    const afterFirst = await orderState(accountId, submitted.id);
    expect(afterFirst.status).toBe('PARTIALLY_FILLED');
    expect(afterFirst.filledQuantity).toBeGreaterThan(0);
    expect(afterFirst.filledQuantity).toBeLessThanOrEqual(0.05 * 0.25 + 1e-6);

    for (let cycle = 0; cycle < 40; cycle += 1) {
      const state = await orderState(accountId, submitted.id);
      if (state.status === 'FILLED') break;
      await orders.matchOpenOrders(() => 9900, accountId);
    }
    const finalState = await orderState(accountId, submitted.id);
    expect(finalState.status).toBe('FILLED');
    expect(finalState.fillQuantity).toBeCloseTo(0.05, 8);
    expect((await trading().reconcileAccount(accountId)).reconciled).toBe(true);
  });

  it('keeps kill switch, pending orders, breakers and stopped automation state across a restart', async () => {
    const accountId = await createAccount();
    const haltedAccountId = await createAccount();
    const pending = await trading().submitPendingOrder(pendingBuyInput(accountId, `restart-pending-${randomUUID()}`));
    await officeService().activateKillSwitch(haltedAccountId);
    await risk().trip(accountId, ['ORDER_RATE'], { reason: 'restart test' });
    await db().transaction(client => client.query(
      `INSERT INTO vto_automation_state(account_id,running,run_generation) VALUES($1,TRUE,4)`, [accountId],
    ));

    // Fresh process-like instances read the same database.
    const restartedPersistence = new PersistenceService();
    await restartedPersistence.onModuleInit();
    try {
      const restartedOffice = new OfficeService(restartedPersistence, new EventsRepository(restartedPersistence));
      await restartedOffice.onModuleInit();
      const restartedRisk = new RiskRepository(restartedPersistence);
      const restartedTrading = new TradingRepository(restartedPersistence, restartedRisk);
      await restartedTrading.reconcileAllOrderStates();

      expect(restartedOffice.isKillSwitchActive(haltedAccountId)).toBe(true);
      expect(restartedOffice.isKillSwitchActive(accountId)).toBe(false);
      const orders = await restartedTrading.listOrders(20, accountId);
      expect(orders.find(order => order.id === pending.id)?.status).toBe('PENDING');
      const breakers = await restartedRisk.listBreakers(accountId);
      expect(breakers.breakers.find(item => item.breaker === 'ORDER_RATE')?.active).toBe(true);
      expect((await restartedTrading.reconcileAccount(accountId)).reconciled).toBe(true);
      // Restart never auto-fills or auto-resumes: the order stays pending despite the market price.
      const ordersAtMarket = new OrdersService(
        new AgentsService(restartedPersistence, new AgentsRepository(restartedPersistence)),
        restartedOffice, restartedPersistence, restartedTrading,
        { isFresh: () => true, getPrice: () => 10000 } as unknown as MarketDataService,
        new RiskService(restartedRisk, restartedOffice),
      );
      await ordersAtMarket.refresh(accountId);
      // The persisted breaker blocks the fill attempt after restart and the order row remains untouched.
      await expect(ordersAtMarket.applyFill(pending.id, 0.005, 9900, accountId)).rejects.toThrow(/risk checks|PERSISTED_BREAKER_ACTIVE/);
      const after = await db().transaction(client => client.query<{ status: string; filled_quantity: string }>(
        'SELECT status,filled_quantity::text FROM vto_orders WHERE account_id=$1 AND order_id=$2', [accountId, pending.id],
      ));
      expect(after.rows[0].status).toBe('PENDING');
      expect(Number(after.rows[0].filled_quantity)).toBe(0);
    } finally {
      await restartedPersistence.onModuleDestroy();
    }
  });
});

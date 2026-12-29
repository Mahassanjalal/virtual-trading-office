import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PersistenceService } from '../persistence/persistence.service';
import { AuditService } from './audit.service';

const enabled = Boolean(process.env.DATABASE_URL);
const accountIds: string[] = [];
let persistence: PersistenceService | undefined;

async function createAccount(): Promise<string> {
  const accountId = `it-audit-${randomUUID()}`;
  if (!persistence) throw new Error('Persistence fixture is not initialized.');
  await persistence.transaction(async client => {
    await client.query(`INSERT INTO vto_accounts(account_id,mode,currency) VALUES($1,'PAPER','USD')`, [accountId]);
    await client.query('INSERT INTO vto_account_balances(account_id,starting_cash_usd,cash_usd) VALUES($1,10000,10000)', [accountId]);
  });
  accountIds.push(accountId);
  return accountId;
}

describe.skipIf(!enabled)('AuditService search', () => {
  beforeAll(async () => {
    persistence = new PersistenceService();
    await persistence.onModuleInit();
  });

  afterAll(async () => {
    if (persistence?.isEnabled() && accountIds.length) {
      await persistence.transaction(async client => {
        await client.query("SET LOCAL session_replication_role = 'replica'");
        await client.query('DELETE FROM vto_audit_logs WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_account_balances WHERE account_id=ANY($1::text[])', [accountIds]);
        await client.query('DELETE FROM vto_accounts WHERE account_id=ANY($1::text[])', [accountIds]);
      });
    }
    await persistence?.onModuleDestroy();
  });

  it('filters by action, searches details, paginates and isolates accounts', async () => {
    const accountId = await createAccount();
    const otherAccount = await createAccount();
    const db = persistence;
    if (!db) throw new Error('Persistence fixture is not initialized.');
    await db.transaction(async client => {
      const insert = (action: string, details: Record<string, unknown>, account = accountId) => client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'TEST',$4,$5::jsonb)`,
        [randomUUID(), account, action, 'res-1', JSON.stringify(details)],
      );
      await insert('RISK_POLICY_UPDATED', { version: 1 });
      await insert('RISK_POLICY_UPDATED', { version: 2, note: 'raised limit for trend desk' });
      await insert('RISK_BREAKER_TRIPPED', { breaker: 'DRAWDOWN' });
      await insert('AUTH_LOGIN', { ok: true }, otherAccount);
    });

    const service = new AuditService(db);
    const all = await service.search(accountId, {});
    expect(all.total).toBe(3);
    expect(all.entries.every(entry => !('account' in entry))).toBe(true);

    const policy = await service.search(accountId, { action: 'risk_policy_updated' });
    expect(policy.total).toBe(2);
    expect(policy.entries.every(entry => entry.action === 'RISK_POLICY_UPDATED')).toBe(true);

    const search = await service.search(accountId, { search: 'trend desk' });
    expect(search.total).toBe(1);
    expect(search.entries[0].details).toMatchObject({ version: 2 });

    const breaker = await service.search(accountId, { search: 'DRAWDOWN' });
    expect(breaker.entries[0].action).toBe('RISK_BREAKER_TRIPPED');

    const firstPage = await service.search(accountId, { limit: 2, offset: 0 });
    const secondPage = await service.search(accountId, { limit: 2, offset: 2 });
    expect(firstPage.entries).toHaveLength(2);
    expect(secondPage.entries).toHaveLength(1);
    expect(firstPage.total).toBe(3);

    const other = await service.search(otherAccount, {});
    expect(other.entries.map(entry => entry.action)).toEqual(['AUTH_LOGIN']);

    await expect(service.search(accountId, { from: 'not-a-date' })).rejects.toThrow(/ISO date/);
    const future = await service.search(accountId, { from: '2999-01-01T00:00:00.000Z' });
    expect(future.total).toBe(0);
  });

  it('fails closed without PostgreSQL storage', async () => {
    const service = new AuditService({ isEnabled: () => false } as unknown as PersistenceService);
    await expect(service.search('default-paper', {})).rejects.toThrow(/requires PostgreSQL/);
  });
});

import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { PersistenceService } from '../persistence/persistence.service';
import type { PoolClient } from 'pg';

describe('AuthService', () => {
  it('fails closed when persistent sessions are unavailable', async () => {
    const persistence = { isEnabled: () => false } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.login('admin@example.com', 'some-long-password')).rejects.toThrow(/requires PostgreSQL/);
    await expect(service.authenticate('opaque-token')).rejects.toThrow(/requires PostgreSQL/);
  });

  it('derives the authenticated role from the active account membership', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{
      user_id: 'user-1', account_id: 'default-paper', email: 'member@example.com',
      role: 'VIEWER', is_active: true, expires_at: new Date(Date.now() + 60_000),
    }] });
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    const user = await service.authenticate('opaque-token');
    expect(user).toEqual({
      userId: 'user-1', accountId: 'default-paper', email: 'member@example.com', role: 'VIEWER',
    });
    expect(query.mock.calls[0]?.[0]).toContain('JOIN vto_account_memberships');
    expect(query.mock.calls[0]?.[0]).toContain('s.active_account_id');
  });

  it('does not accept empty credentials', async () => {
    const query = vi.fn(async (sql: string) => ({
      rows: sql.includes('SELECT failed_attempts')
        ? [{ failed_attempts: 0, window_started_at: new Date(), locked_until: null }]
        : [],
    }));
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.login('', '')).rejects.toThrow(/Invalid email or password/);
  });
});

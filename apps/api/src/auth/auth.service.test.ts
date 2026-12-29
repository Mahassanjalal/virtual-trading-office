import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { scryptSync } from 'node:crypto';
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

  it('authenticates through a selected account membership', async () => {
    const salt = Buffer.alloc(16, 7);
    const passwordHash = `scrypt:${salt.toString('hex')}:${scryptSync('correct-password', salt, 64).toString('hex')}`;
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT failed_attempts')) {
        return { rows: [{ failed_attempts: 0, window_started_at: new Date(), locked_until: null }] };
      }
      if (sql.includes('SELECT u.user_id,m.account_id')) {
        return { rows: [{
          user_id: 'owner-1', account_id: 'paper-12345678-1234-1234-1234-123456789012',
          email: 'owner@example.com', password_hash: passwordHash, role: 'OWNER', is_active: true,
        }] };
      }
      return { rows: [] };
    });
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    const session = await service.login('owner@example.com', 'correct-password', 'paper-12345678-1234-1234-1234-123456789012');
    expect(session.user.accountId).toBe('paper-12345678-1234-1234-1234-123456789012');
    const membershipLookup = calls.find(call => call.sql.includes('SELECT u.user_id,m.account_id'));
    expect(membershipLookup?.params).toEqual(['paper-12345678-1234-1234-1234-123456789012', 'owner@example.com']);
  });

  it('provisions a paper account and grants its creator owner membership atomically', async () => {
    const calls: string[] = [];
    const query = vi.fn(async (sql: string) => { calls.push(sql); return { rows: [], rowCount: 1 }; });
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    const account = await service.createAccount({
      userId: 'owner-1', accountId: 'default-paper', email: 'owner@example.com', role: 'OWNER',
    });
    expect(account.accountId).toMatch(/^paper-/);
    expect(account.mode).toBe('PAPER');
    expect(account.startingCash).toBeGreaterThan(0);
    expect(calls.some(sql => sql.includes('INSERT INTO vto_accounts'))).toBe(true);
    expect(calls.some(sql => sql.includes('INSERT INTO vto_account_balances'))).toBe(true);
    expect(calls.some(sql => sql.includes('INSERT INTO vto_account_memberships'))).toBe(true);
    expect(calls.some(sql => sql.includes('PAPER_ACCOUNT_CREATED'))).toBe(true);
  });

  it('does not allow non-owners to provision paper accounts', async () => {
    const persistence = { isEnabled: () => true } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.createAccount({
      userId: 'operator-1', accountId: 'default-paper', email: 'operator@example.com', role: 'OPERATOR',
    })).rejects.toThrow(/Only an owner/);
  });

  it('revokes a non-owner membership inside the active account', async () => {
    const statements: string[] = [];
    const query = vi.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes('SELECT role FROM vto_account_memberships')) return { rows: [{ role: 'OPERATOR' }] };
      return { rows: [], rowCount: 1 };
    });
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    const result = await service.removeAccountMember({
      userId: 'owner-1', accountId: 'paper-a', email: 'owner@example.com', role: 'OWNER',
    }, 'member-1');
    expect(result).toEqual({ removed: true, userId: 'member-1', accountId: 'paper-a' });
    expect(statements.some(sql => sql.includes('DELETE FROM vto_account_memberships'))).toBe(true);
    expect(statements.some(sql => sql.includes('AUTH_ACCOUNT_MEMBER_REMOVED'))).toBe(true);
  });

  it('protects the owner membership from removal', async () => {
    const query = vi.fn(async () => ({ rows: [{ role: 'OWNER' }] }));
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.removeAccountMember({
      userId: 'owner-1', accountId: 'paper-a', email: 'owner@example.com', role: 'OWNER',
    }, 'owner-1')).rejects.toThrow(/owner membership cannot be removed/i);
  });

  it('lists members only for the authenticated account and includes active role status', async () => {
    const query=vi.fn(async(sql:string,params:unknown[]=[] )=>{void params;return {rows:[{user_id:'owner-1',email:'owner@example.com',role:'OWNER',is_active:true},{user_id:'member-1',email:'member@example.com',role:'VIEWER',is_active:false}]};});
    const persistence={isEnabled:()=>true,transaction:async(work:(client:PoolClient)=>Promise<unknown>)=>work({query} as unknown as PoolClient)} as unknown as PersistenceService;
    const service=new AuthService(persistence);
    const members=await service.listAccountMembers({userId:'owner-1',accountId:'paper-a',email:'owner@example.com',role:'OWNER'});
    expect(members).toEqual([{userId:'owner-1',email:'owner@example.com',role:'OWNER',isActive:true},{userId:'member-1',email:'member@example.com',role:'VIEWER',isActive:false}]);
    expect(query.mock.calls[0]?.[0]).toContain('WHERE m.account_id=$1');
    expect(query.mock.calls[0]?.[1]).toEqual(['paper-a']);
  });

  it('adds an existing login identity to the active account with a scoped role', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT user_id,email,is_active')) {
        return { rows: [{ user_id: 'member-1', email: 'member@example.com', is_active: true }] };
      }
      return { rows: [], rowCount: 1 };
    });
    const persistence = {
      isEnabled: () => true,
      transaction: async (work: (client: PoolClient) => Promise<unknown>) =>
        work({ query } as unknown as PoolClient),
    } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    const member = await service.addAccountMember({
      userId: 'owner-1', accountId: 'paper-a', email: 'owner@example.com', role: 'OWNER',
    }, 'member@example.com', 'OPERATOR');
    expect(member).toEqual({
      userId: 'member-1', accountId: 'paper-a', email: 'member@example.com', role: 'OPERATOR',
    });
    const insert = calls.find(call => call.sql.includes('INSERT INTO vto_account_memberships'));
    expect(insert?.params).toEqual(['paper-a','member-1','OPERATOR']);
  });
});

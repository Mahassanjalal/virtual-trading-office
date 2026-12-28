import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { PersistenceService } from '../persistence/persistence.service';

describe('AuthService', () => {
  it('fails closed when persistent sessions are unavailable', async () => {
    const persistence = { isEnabled: () => false } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.login('admin@example.com', 'some-long-password')).rejects.toThrow(/requires PostgreSQL/);
    await expect(service.authenticate('opaque-token')).rejects.toThrow(/requires PostgreSQL/);
  });

  it('does not accept empty credentials', async () => {
    const persistence = { isEnabled: () => true, transaction: vi.fn(async () => ({ rows: [] })) } as unknown as PersistenceService;
    const service = new AuthService(persistence);
    await expect(service.login('', '')).rejects.toThrow(/Invalid email or password/);
  });
});

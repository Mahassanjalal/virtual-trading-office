import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, vtoApi } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('typed office API client', () => {
  it('fetches health from the configured API base URL', async () => {
    const payload = { status: 'ok', mode: 'PAPER', liveTradingEnabled: false, killSwitchActive: false, uptimeSeconds: 12, storage: 'IN_MEMORY' };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal('fetch', fetchMock);
    await expect(vtoApi.health()).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/v1/health', { headers: { Accept: 'application/json' } });
  });
  it('preserves 401 response details for expired session recovery', async () => {\n    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({ message: 'Session is invalid or expired.' }) }));\n    await expect(vtoApi.agents()).rejects.toMatchObject({ name: 'ApiRequestError', status: 401, message: 'Session is invalid or expired.' });\n  });\n  it('rejects a failed API response instead of treating it as valid data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' }));
    await expect(vtoApi.agents()).rejects.toThrow('VTO API 503 Unavailable');
  });
});

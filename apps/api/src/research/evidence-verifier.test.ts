import { describe, expect, it, vi } from 'vitest';
import { validateEvidenceUrl, verifyEvidenceUrls } from './evidence-verifier';

function htmlResponse(status: number): Response {
  return new Response('<html><body>reference</body></html>', { status, headers: { 'Content-Type': 'text/html' } });
}

describe('evidence URL verification', () => {
  it('rejects non-https, loopback, private and malformed URLs before any fetch', () => {
    expect(validateEvidenceUrl('http://example.com/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://localhost/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://127.0.0.1/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://10.0.0.5/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://192.168.1.2/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://172.16.0.3/a').ok).toBe(false);
    expect(validateEvidenceUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateEvidenceUrl('not a url').ok).toBe(false);
    expect(validateEvidenceUrl('https://example.com/research').ok).toBe(true);
  });

  it('marks a 200 response as VERIFIED and a 404 as UNREACHABLE without following redirects', async () => {
    const fetchMock = vi.fn(async (...args: unknown[]) => {
      const value = String(args[0]);
      if (value.includes('good')) return htmlResponse(200);
      if (value.includes('missing')) return htmlResponse(404);
      return new Response(null, { status: 302, headers: { Location: 'https://example.com/other' } });
    });
    const now = () => new Date('2026-12-29T10:00:00.000Z');
    const results = await verifyEvidenceUrls([
      'https://example.com/good', 'https://example.com/missing', 'https://example.com/redirect',
      'https://localhost/private', 'http://example.com/insecure',
    ], fetchMock as unknown as typeof fetch, now);
    expect(results.map(item => item.status)).toEqual(['VERIFIED', 'UNREACHABLE', 'INVALID', 'INVALID', 'INVALID']);
    expect(results[0].httpStatus).toBe(200);
    expect(results[1].httpStatus).toBe(404);
    expect(results[2].detail).toMatch(/Redirects are not followed/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every((call: unknown[]) => (call[1] as RequestInit | undefined)?.redirect === 'manual')).toBe(true);
    expect(results[0].checkedAt).toBe('2026-12-29T10:00:00.000Z');
  });

  it('records network failures as UNREACHABLE and caps the number of checked URLs', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('connect ETIMEDOUT'); });
    const results = await verifyEvidenceUrls([
      'https://example.com/1', 'https://example.com/2', 'https://example.com/3',
      'https://example.com/4', 'https://example.com/5', 'https://example.com/6',
    ], fetchMock as unknown as typeof fetch);
    expect(results.filter(item => item.status === 'UNREACHABLE')).toHaveLength(5);
    expect(results[0].detail).toMatch(/ETIMEDOUT/);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(results[5].detail).toMatch(/Only the first 5/);
  });
});

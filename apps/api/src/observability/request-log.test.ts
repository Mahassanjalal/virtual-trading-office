import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { structuredRequestLog } from './request-log';

function fakeExchange(options: { url: string; headers?: Record<string, string>; status?: number; method?: string }) {
  const request = { originalUrl: options.url, url: options.url, method: options.method ?? 'GET', headers: options.headers ?? {} };
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  const response = Object.assign(emitter, {
    statusCode: options.status ?? 200,
    setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value; },
  });
  return { request, response, headers };
}

describe('structured request log', () => {
  it('logs method, path without query, status and request id, with no headers or secrets', () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: string) => { logs.push(line); });
    try {
      const { request, response, headers } = fakeExchange({
        url: '/api/v1/orders?token=secret-query&accountId=paper-123',
        headers: { authorization: 'Bearer super-secret-token', 'x-request-id': 'trace-abc-12345', cookie: 'session=abc' },
        status: 201, method: 'POST',
      });
      const next = vi.fn();
      structuredRequestLog(request as never, response as never, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(headers['x-request-id']).toBe('trace-abc-12345');
      response.emit('finish');
      expect(logs).toHaveLength(1);
      const entry = JSON.parse(logs[0]);
      expect(entry).toMatchObject({ msg: 'http_request', level: 'info', requestId: 'trace-abc-12345', method: 'POST', path: '/api/v1/orders', status: 201 });
      expect(typeof entry.durationMs).toBe('number');
      expect(logs[0]).not.toMatch(/secret|Bearer|cookie|session|super-secret|accountId=/i);
    } finally { spy.mockRestore(); }
  });

  it('generates a request id when the header is missing or unsafe and grades error levels', () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: string) => { logs.push(line); });
    try {
      const { request, response, headers } = fakeExchange({ url: '/api/v1/health', headers: { 'x-request-id': 'bad id with spaces!' }, status: 503 });
      structuredRequestLog(request as never, response as never, vi.fn());
      expect(headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      response.emit('finish');
      expect(JSON.parse(logs[0])).toMatchObject({ level: 'error', path: '/api/v1/health', status: 503 });
    } finally { spy.mockRestore(); }
  });
});

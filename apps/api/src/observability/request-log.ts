import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Structured JSON request log. Only correlation data is recorded: method,
 * path without query string, status and duration. No headers, bodies, tokens,
 * passwords, emails or query values are logged.
 */
export function structuredRequestLog(request: Request, response: Response, next: NextFunction): void {
  const incoming = request.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && /^[a-zA-Z0-9_.-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  response.setHeader('X-Request-Id', requestId);
  const startedAt = Date.now();
  response.on('finish', () => {
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0];
    const level = response.statusCode >= 500 ? 'error' : response.statusCode >= 400 ? 'warn' : 'info';
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({
      ts: new Date().toISOString(), level, msg: 'http_request', requestId,
      method: request.method, path, status: response.statusCode, durationMs: Date.now() - startedAt,
    }));
  });
  next();
}

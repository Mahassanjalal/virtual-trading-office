import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { Reflector } from '@nestjs/core';

describe('AuthGuard', () => {
  it('requires bearer authentication on protected endpoints', async () => {
    const guard = new AuthGuard(new Reflector(), {} as AuthService);
    const context = {
      getHandler: () => () => undefined,
      getClass: () => class ProtectedController {},
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    } as never;
    await expect(guard.canActivate(context)).rejects.toThrow(/bearer access token/);
  });
});

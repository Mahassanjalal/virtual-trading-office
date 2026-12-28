import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { IS_PUBLIC_KEY } from './public.decorator';
import { VTO_ROLES_KEY } from './roles.decorator';
import type { AuthenticatedUser, VtoRole } from './auth.types';

type AuthRequest = Request & { user?: AuthenticatedUser };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('A bearer access token is required.');
    const user = await this.auth.authenticate(header.slice(7).trim());
    if (user.accountId !== 'default-paper') {
      throw new ForbiddenException('This account is not enabled for trading access yet. Account-scoped execution is not available.');
    }
    request.user = user;
    const allowed = this.reflector.getAllAndOverride<VtoRole[]>(VTO_ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (allowed?.length && !allowed.includes(user.role)) {
      throw new ForbiddenException('Your role is not permitted to perform this operation.');
    }
    return true;
  }
}

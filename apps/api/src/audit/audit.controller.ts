import { Controller, Get, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { Roles } from '../auth/roles.decorator';
import { AuditService } from './audit.service';

type AuthRequest = Request & { user: AuthenticatedUser };

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Roles('OWNER', 'ADMIN')
  @Get()
  search(
    @Req() request: AuthRequest,
    @Query('action') action?: string,
    @Query('search') search?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.audit.search(request.user.accountId, {
      action, search, from, to,
      limit: limit === undefined ? undefined : Number(limit),
      offset: offset === undefined ? undefined : Number(offset),
    });
  }
}

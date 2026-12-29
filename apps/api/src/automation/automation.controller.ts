import { ConflictException, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { AutomationStatus } from '@vto/contracts';
import { AutomationService } from './automation.service';
import { Roles } from '../auth/roles.decorator';

type AuthRequest = Request & { user: AuthenticatedUser };

@Controller('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}
  @Get('status') status(@Req() request: AuthRequest): AutomationStatus { return this.automation.status(request.user.accountId); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('start') async start(@Req() request: AuthRequest): Promise<AutomationStatus> { try { return await this.automation.start(request.user.accountId); } catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Cannot start automation'); } }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post('stop') async stop(@Req() request: AuthRequest): Promise<AutomationStatus> { return this.automation.stopAndWait(request.user.accountId); }
}

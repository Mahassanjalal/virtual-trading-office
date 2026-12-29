import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { TradingAgent } from '@vto/contracts';
import { AgentsService } from './agents.service';
import { AgentDecisionsRepository } from './decisions.repository';
import { CreateAgentDto } from './create-agent.dto';
import { UpdateAgentStatusDto } from './update-agent-status.dto';
import { UpdateAgentConfigDto } from './update-agent-config.dto';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService, private readonly decisions: AgentDecisionsRepository) {}
  private account(request: Request): string { return (request as Request & {user:AuthenticatedUser}).user.accountId; }

  @Get() list(@Req() request: Request): Promise<TradingAgent[]> { return this.agents.list(this.account(request)); }
  @Get(':id') get(@Req() request: Request,@Param('id') id: string): Promise<TradingAgent> { return this.agents.get(id,this.account(request)); }
  /** Recent decision traces: strategy reason, risk outcome, order link and config version. */
  @Get(':id/decisions') listDecisions(@Req() request: Request,@Param('id') id: string,@Query('limit') limit?: string) {
    return this.decisions.list(this.account(request), id, Number(limit ?? 30));
  }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post() create(@Req() request: Request,@Body() input: CreateAgentDto): Promise<TradingAgent> { return this.agents.create(input,this.account(request)); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Get(':id/config/history') configHistory(@Req() request: Request,@Param('id') id: string) {
    return this.agents.configHistory(id,this.account(request));
  }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Patch(':id/config') updateConfig(@Req() request: Request,@Param('id') id: string,@Body() body: UpdateAgentConfigDto): Promise<TradingAgent> {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.agents.updateConfig(id,body,user.accountId,user.userId);
  }
  @Patch(':id/status') setStatus(@Req() request: Request,@Param('id') id: string,@Body() body: UpdateAgentStatusDto): Promise<TradingAgent> {
    return this.agents.setStatus(id,body.status,this.account(request));
  }
}

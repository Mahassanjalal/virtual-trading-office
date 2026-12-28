import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { TradingAgent } from '@vto/contracts';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './create-agent.dto';
import { UpdateAgentStatusDto } from './update-agent-status.dto';
import { Roles } from '../auth/roles.decorator';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}
  @Get() list(): TradingAgent[] { return this.agents.list(); }
  @Get(':id') get(@Param('id') id: string): TradingAgent { return this.agents.get(id); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Post() create(@Body() input: CreateAgentDto): TradingAgent { return this.agents.create(input); }
  @Roles('OWNER', 'ADMIN', 'OPERATOR')
  @Patch(':id/status') setStatus(@Param('id') id: string, @Body() body: UpdateAgentStatusDto): TradingAgent {
    return this.agents.setStatus(id, body.status);
  }
}

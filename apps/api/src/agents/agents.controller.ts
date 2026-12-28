import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { AgentStatus, TradingAgent } from '@vto/contracts';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './create-agent.dto';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}
  @Get() list(): TradingAgent[] { return this.agents.list(); }
  @Get(':id') get(@Param('id') id: string): TradingAgent { return this.agents.get(id); }
  @Post() create(@Body() input: CreateAgentDto): TradingAgent { return this.agents.create(input); }
  @Patch(':id/status') setStatus(@Param('id') id: string, @Body() body: { status: AgentStatus }): TradingAgent {
    if (!['ACTIVE', 'WATCHING', 'PAUSED', 'STOPPED'].includes(body.status)) throw new Error('Invalid agent status');
    return this.agents.setStatus(id, body.status);
  }
}

import { Module } from '@nestjs/common';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { AgentsRepository } from './agents.repository';
import { AgentDecisionsRepository } from './decisions.repository';
@Module({ controllers: [AgentsController], providers: [AgentsService, AgentsRepository, AgentDecisionsRepository], exports: [AgentsService, AgentDecisionsRepository] })
export class AgentsModule {}

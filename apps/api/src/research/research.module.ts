import { Module } from '@nestjs/common';
import { ResearchController } from './research.controller';
import { ResearchService } from './research.service';
import { AgentsModule } from '../agents/agents.module';
@Module({imports:[AgentsModule],controllers:[ResearchController],providers:[ResearchService]})
export class ResearchModule {}

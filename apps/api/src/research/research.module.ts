import { Module } from '@nestjs/common';
import { ResearchController } from './research.controller';
import { ResearchService } from './research.service';
import { ResearchGenerationProvider } from './research-generation.provider';
import { AgentsModule } from '../agents/agents.module';
@Module({imports:[AgentsModule],controllers:[ResearchController],providers:[ResearchService,ResearchGenerationProvider]})
export class ResearchModule {}

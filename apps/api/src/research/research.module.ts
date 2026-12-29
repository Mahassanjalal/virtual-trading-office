import { Module } from '@nestjs/common';
import { ResearchController } from './research.controller';
import { ResearchService } from './research.service';
import { ResearchGenerationProvider } from './research-generation.provider';
@Module({controllers:[ResearchController],providers:[ResearchService,ResearchGenerationProvider]})
export class ResearchModule {}

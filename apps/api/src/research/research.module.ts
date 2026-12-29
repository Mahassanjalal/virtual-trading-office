import { Module } from '@nestjs/common';
import { ResearchController } from './research.controller';
import { EVIDENCE_VERIFIER, ResearchService } from './research.service';
import { ResearchGenerationProvider } from './research-generation.provider';
import { verifyEvidenceUrls } from './evidence-verifier';
@Module({
  controllers: [ResearchController],
  providers: [ResearchService, ResearchGenerationProvider, { provide: EVIDENCE_VERIFIER, useValue: verifyEvidenceUrls }],
})
export class ResearchModule {}

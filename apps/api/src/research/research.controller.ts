import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { Roles } from '../auth/roles.decorator';
import { CreateStrategyProposalDto, ReviewStrategyProposalDto } from './research.dto';
import { GenerateStrategyProposalDto } from './generate-strategy-proposal.dto';
import { ResearchService } from './research.service';

@Controller('research/proposals')
export class ResearchController {
  constructor(private readonly research: ResearchService) {}
  private user(request: Request): AuthenticatedUser { return (request as Request & {user:AuthenticatedUser}).user; }

  @Get()
  list(@Req() request: Request) { return this.research.list(this.user(request)); }

  @Roles('OWNER','ADMIN','RESEARCHER')
  @Post('generate')
  generate(@Req() request: Request,@Body() input: GenerateStrategyProposalDto) {
    return this.research.generate(this.user(request),input);
  }

  @Roles('OWNER','ADMIN','RESEARCHER')
  @Post()
  create(@Req() request: Request,@Body() input: CreateStrategyProposalDto) {
    return this.research.create(this.user(request),input);
  }

  @Roles('OWNER','ADMIN')
  @Post(':id/approve')
  approve(@Req() request: Request,@Param('id') id: string,@Body() body: ReviewStrategyProposalDto) {
    return this.research.review(this.user(request),id,'APPROVE',body?.comment);
  }

  @Roles('OWNER','ADMIN')
  @Post(':id/reject')
  reject(@Req() request: Request,@Param('id') id: string,@Body() body: {comment?:string}) {
    return this.research.review(this.user(request),id,'REJECT',body?.comment);
  }

  @Roles('OWNER','ADMIN','RESEARCHER')
  @Post(':id/verify-evidence')
  verifyEvidence(@Req() request: Request,@Param('id') id: string) {
    return this.research.recheckEvidence(this.user(request),id);
  }

  @Roles('OWNER','ADMIN','OPERATOR')
  @Post(':id/deploy-paper')
  deployPaper(@Req() request: Request,@Param('id') id: string) {
    return this.research.deployPaper(this.user(request),id);
  }
}

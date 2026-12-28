import { IsIn } from 'class-validator';
import type { AgentStatus } from '@vto/contracts';
export class UpdateAgentStatusDto {
  @IsIn(['ACTIVE', 'WATCHING', 'PAUSED', 'STOPPED']) status!: AgentStatus;
}

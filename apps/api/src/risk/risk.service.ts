import { BadRequestException, Injectable } from '@nestjs/common';
import { OfficeService } from '../office/office.service';
import { RiskRepository } from './risk.repository';
import {
  defaultRiskPolicy, validateRiskPolicyValues, type AccountRiskPolicy, type AccountRiskPolicyInput,
} from './risk-policy';

@Injectable()
export class RiskService {
  private readonly memoryPolicies = new Map<string, AccountRiskPolicy>();

  constructor(private readonly repository: RiskRepository, private readonly office: OfficeService) {}

  async getPolicy(accountId: string): Promise<AccountRiskPolicy> {
    if (this.repository.isEnabled()) return this.repository.get(accountId);
    return this.memoryPolicies.get(accountId) ?? defaultRiskPolicy(accountId);
  }

  async updatePolicy(
    accountId: string, input: Partial<AccountRiskPolicyInput>, actorUserId?: string,
  ): Promise<AccountRiskPolicy> {
    let values: AccountRiskPolicyInput;
    try { values = validateRiskPolicyValues(input); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid risk policy.'); }

    let saved: AccountRiskPolicy;
    if (this.repository.isEnabled()) {
      try { saved = await this.repository.update(accountId, values, actorUserId); }
      catch (error) {
        const message = error instanceof Error ? error.message : 'Risk policy update failed.';
        if (message.includes('does not exist')) throw new BadRequestException(message);
        throw error;
      }
    } else {
      const current = this.memoryPolicies.get(accountId) ?? defaultRiskPolicy(accountId);
      saved = { ...current, ...values, version: current.version + 1, updatedAt: new Date().toISOString(),
        ...(actorUserId ? { updatedByUserId: actorUserId } : {}) };
      this.memoryPolicies.set(accountId, saved);
    }
    this.office.addEvent(
      'RISK_POLICY_UPDATED',
      `Account risk policy updated to version ${saved.version}: max order $${saved.maxOrderNotionalUsd}, `
      + `daily loss limit $${saved.dailyLossLimitUsd}, drawdown limit ${saved.maxDailyDrawdownPct}%. Live trading stays disabled.`,
      undefined, accountId,
    );
    return saved;
  }
}

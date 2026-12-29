import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { RiskReason } from '@vto/contracts';
import { breakerForReason, isPaperBreaker, PAPER_BREAKERS, type PaperBreaker } from '@vto/trading-domain';
import { OfficeService } from '../office/office.service';
import { RiskRepository, type AccountBreakersView, type BreakerHistoryEntry, type BreakerState } from './risk.repository';
import {
  defaultRiskPolicy, validateRiskPolicyValues, type AccountRiskPolicy, type AccountRiskPolicyInput,
} from './risk-policy';

export type { AccountBreakersView, BreakerHistoryEntry, BreakerState } from './risk.repository';

interface MemoryBreakerState {
  breakers: Map<string, BreakerState>;
  history: BreakerHistoryEntry[];
}

@Injectable()
export class RiskService {
  private readonly memoryPolicies = new Map<string, AccountRiskPolicy>();
  private readonly memoryBreakers = new Map<string, MemoryBreakerState>();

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

  private memoryState(accountId: string): MemoryBreakerState {
    let state = this.memoryBreakers.get(accountId);
    if (!state) { state = { breakers: new Map(), history: [] }; this.memoryBreakers.set(accountId, state); }
    return state;
  }

  /** Breakers that must trip when the given risk reasons occur (empty when none apply). */
  breakersForReasons(reasons: RiskReason[]): PaperBreaker[] {
    const found = reasons.map(reason => breakerForReason(reason)).filter((value): value is PaperBreaker => value !== null);
    return [...new Set(found)];
  }

  /**
   * Persists breaker trips for risk rejections and blocked fills. In PostgreSQL
   * mode the trip is durable and blocks later orders and fills until reset.
   */
  async recordBreakerTrips(
    accountId: string, reasons: RiskReason[],
    context: { orderId?: string; source?: string; actorUserId?: string; details?: Record<string, unknown> } = {},
  ): Promise<string[]> {
    const breakers = this.breakersForReasons(reasons);
    if (breakers.length === 0) return [];
    const reason = `Risk reasons: ${reasons.join(', ')}`;
    let tripped: string[];
    if (this.repository.isEnabled()) {
      tripped = await this.repository.trip(accountId, breakers, { reason, ...context });
    } else {
      const state = this.memoryState(accountId);
      tripped = [];
      const now = new Date().toISOString();
      for (const breaker of breakers) {
        const current = state.breakers.get(breaker);
        if (current?.active) continue;
        state.breakers.set(breaker, {
          breaker, active: true, reason, trippedAt: now, resetAt: null,
        });
        state.history.unshift({
          breaker, action: 'TRIPPED', reason, createdAt: now,
          ...(context.actorUserId ? { actorUserId: context.actorUserId } : {}),
          details: { ...(context.orderId ? { orderId: context.orderId } : {}), ...(context.details ?? {}) },
        });
        tripped.push(breaker);
      }
      state.history = state.history.slice(0, 25);
    }
    for (const breaker of tripped) {
      this.office.addEvent('RISK_BREAKER_TRIPPED',
        `Risk breaker ${breaker} tripped: ${reason}. New orders and fills stay blocked until an operator resets this breaker.`,
        undefined, accountId);
    }
    return tripped;
  }

  async activeBreakers(accountId: string): Promise<string[]> {
    if (this.repository.isEnabled()) return this.repository.listActiveBreakers(accountId);
    const state = this.memoryBreakers.get(accountId);
    if (!state) return [];
    return [...state.breakers.values()].filter(item => item.active).map(item => item.breaker).sort();
  }

  async listBreakers(accountId: string): Promise<AccountBreakersView> {
    const stored: AccountBreakersView = this.repository.isEnabled()
      ? await this.repository.listBreakers(accountId)
      : (() => {
        const state = this.memoryBreakers.get(accountId);
        return { breakers: state ? [...state.breakers.values()] : [], history: state?.history.slice(0, 25) ?? [] };
      })();
    const byName = new Map(stored.breakers.map(item => [item.breaker, item]));
    const breakers = PAPER_BREAKERS.map(name => byName.get(name) ?? {
      breaker: name, active: false, reason: null, trippedAt: null, resetAt: null,
    });
    for (const item of stored.breakers) if (!breakers.some(entry => entry.breaker === item.breaker)) breakers.push(item);
    return { breakers, history: stored.history };
  }

  async resetBreaker(accountId: string, breakerInput: string, actorUserId: string): Promise<BreakerState> {
    const breaker = breakerInput.trim().toUpperCase();
    if (!isPaperBreaker(breaker)) throw new BadRequestException(`Unknown breaker: ${breakerInput}.`);
    let reset: BreakerState;
    if (this.repository.isEnabled()) {
      try { reset = await this.repository.resetBreaker(accountId, breaker, actorUserId); }
      catch (error) {
        const message = error instanceof Error ? error.message : 'Breaker reset failed.';
        if (message.includes('not active')) throw new ConflictException(message);
        throw error;
      }
    } else {
      const state = this.memoryBreakers.get(accountId);
      const current = state?.breakers.get(breaker);
      if (!state || !current?.active) throw new ConflictException('Breaker is not active for this account.');
      const now = new Date().toISOString();
      reset = { ...current, active: false, resetAt: now, resetByUserId: actorUserId };
      state.breakers.set(breaker, reset);
      state.history.unshift({ breaker, action: 'RESET', reason: 'Reset by operator', actorUserId, createdAt: now });
      state.history = state.history.slice(0, 25);
    }
    this.office.addEvent('RISK_BREAKER_RESET',
      `Risk breaker ${breaker} reset by operator. Paper orders remain subject to the account risk policy.`, undefined, accountId);
    return reset;
  }
}

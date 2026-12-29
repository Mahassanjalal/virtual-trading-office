import { Injectable, NotFoundException, BadRequestException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AgentStatus, CreateAgentInput, TradingAgent } from '@vto/contracts';
import { PAPER_SYMBOL_ALLOWLIST, validateStrategyParameters } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';
import { AgentsRepository } from './agents.repository';

const DEFAULT_ACCOUNT = 'default-paper';

@Injectable()
export class AgentsService implements OnModuleInit {
  private readonly agents = new Map<string, TradingAgent>();
  constructor(private readonly persistence: PersistenceService, private readonly repository: AgentsRepository) {
    const seed: CreateAgentInput[] = [
      { name: 'Atlas', symbol: 'BTC/USD', strategy: 'Trend following' },
      { name: 'Nova', symbol: 'ETH/USD', strategy: 'Momentum' },
      { name: 'Sage', symbol: 'SOL/USD', strategy: 'Mean reversion' },
      { name: 'Orion', symbol: 'BTC/USD', strategy: 'Breakout' },
      { name: 'Mira', symbol: 'ETH/USD', strategy: 'Volatility filter' },
      { name: 'Zen', symbol: 'SOL/USD', strategy: 'Trend confirmation' },
      { name: 'Quinn', symbol: 'BTC/USD', strategy: 'Paper scalper' },
      { name: 'Echo', symbol: 'ETH/USD', strategy: 'RSI signals' },
    ];
    seed.forEach((input, i) => this.agents.set(`agent-${String(i + 1).padStart(2, '0')}`, {
      id: `agent-${String(i + 1).padStart(2, '0')}`, ...input,
      strategyParameters: validateStrategyParameters(input.strategy,input.strategyParameters), strategyConfigVersion: 1,
      status: i === 4 ? 'PAUSED' : i === 2 || i === 6 ? 'WATCHING' : 'ACTIVE',
      riskBudgetUsd: input.riskBudgetUsd ?? 500, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }));
  }

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (this.repository.isEnabled()) {
      await this.repository.seedDefault(DEFAULT_ACCOUNT,[...this.agents.values()]);
      return;
    }
    const saved = await this.persistence.load<TradingAgent[]>('agents.registry');
    if (saved?.length) { this.agents.clear(); saved.forEach(agent => this.agents.set(agent.id, { ...agent, strategyParameters: validateStrategyParameters(agent.strategy,agent.strategyParameters), strategyConfigVersion: agent.strategyConfigVersion ?? 1 })); }
    else await this.persist();
  }

  private persist(): Promise<void> { return this.persistence.save('agents.registry', this.listFromMemory()); }
  private listFromMemory(): TradingAgent[] { return [...this.agents.values()]; }

  async list(accountId = DEFAULT_ACCOUNT): Promise<TradingAgent[]> {
    if (this.repository.isEnabled()) return this.repository.list(accountId);
    return accountId === DEFAULT_ACCOUNT ? this.listFromMemory() : [];
  }

  async get(id: string, accountId = DEFAULT_ACCOUNT): Promise<TradingAgent> {
    if (this.repository.isEnabled()) {
      const agent = await this.repository.get(accountId,id);
      if (!agent) throw new NotFoundException(`Agent ${id} not found in this paper account`);
      return agent;
    }
    const agent = accountId === DEFAULT_ACCOUNT ? this.agents.get(id) : undefined;
    if (!agent) throw new NotFoundException(`Agent ${id} not found`);
    return agent;
  }

  async create(input: CreateAgentInput, accountId = DEFAULT_ACCOUNT): Promise<TradingAgent> {
    if (!(PAPER_SYMBOL_ALLOWLIST as readonly string[]).includes(input.symbol)) throw new BadRequestException('Symbol is not supported in paper mode');
    let strategyParameters;
    try { strategyParameters = validateStrategyParameters(input.strategy,input.strategyParameters); } catch(error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid strategy parameters.'); }
    const now = new Date().toISOString();
    const agent: TradingAgent = { id: `agent-${randomUUID()}`, ...input, strategyParameters, strategyConfigVersion: 1, status: 'PAUSED', riskBudgetUsd: input.riskBudgetUsd ?? 250, createdAt: now, updatedAt: now };
    if (this.repository.isEnabled()) return this.repository.create(accountId,agent);
    if (accountId !== DEFAULT_ACCOUNT) throw new BadRequestException('Non-default paper accounts require PostgreSQL persistence.');
    this.agents.set(agent.id, agent);
    void this.persist().catch(error => console.error('VTO agent persistence failed', error));
    return agent;
  }

  async configHistory(id: string, accountId = DEFAULT_ACCOUNT): Promise<Array<{configVersion:number;strategyParameters:TradingAgent['strategyParameters'];riskBudgetUsd:number;changedByUserId?:string;createdAt:string}>> {
    const current=await this.get(id,accountId);
    if(this.repository.isEnabled())return this.repository.configHistory(accountId,id);
    return [{configVersion:current.strategyConfigVersion,strategyParameters:current.strategyParameters,riskBudgetUsd:current.riskBudgetUsd,createdAt:current.updatedAt}];
  }

  async updateConfig(
    id: string, input: {strategyParameters?: TradingAgent['strategyParameters']; riskBudgetUsd?: number},
    accountId = DEFAULT_ACCOUNT, actorUserId = 'system',
  ): Promise<TradingAgent> {
    const current = await this.get(id,accountId);
    if(current.status==='ACTIVE'||current.status==='WATCHING')throw new BadRequestException('Pause or stop the agent before changing its strategy configuration.');
    let strategyParameters;
    try { strategyParameters = validateStrategyParameters(current.strategy,input.strategyParameters ?? current.strategyParameters); }
    catch(error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid strategy parameters.'); }
    const riskBudgetUsd = input.riskBudgetUsd ?? current.riskBudgetUsd;
    if (!Number.isFinite(riskBudgetUsd) || riskBudgetUsd < 1 || riskBudgetUsd > 1000) {
      throw new BadRequestException('riskBudgetUsd must be between 1 and 1000 USD.');
    }
    if (this.repository.isEnabled()) {
      const updated = await this.repository.updateConfig(accountId,id,strategyParameters,riskBudgetUsd,actorUserId);
      if (!updated) throw new NotFoundException(`Agent ${id} not found in this paper account`);
      return updated;
    }
    if (accountId !== DEFAULT_ACCOUNT) throw new BadRequestException('Non-default paper accounts require PostgreSQL persistence.');
    const updated = {...current,strategyParameters,riskBudgetUsd,strategyConfigVersion:current.strategyConfigVersion+1,updatedAt:new Date().toISOString()};
    this.agents.set(id,updated);
    void this.persist().catch(error => console.error('VTO agent config persistence failed',error));
    return updated;
  }

  async setStatus(id: string, status: AgentStatus, accountId = DEFAULT_ACCOUNT): Promise<TradingAgent> {
    if (this.repository.isEnabled()) {
      const updated = await this.repository.setStatus(accountId,id,status);
      if (!updated) throw new NotFoundException(`Agent ${id} not found in this paper account`);
      return updated;
    }
    if (accountId !== DEFAULT_ACCOUNT) throw new NotFoundException(`Agent ${id} not found`);
    const agent = await this.get(id,accountId);
    const updated = { ...agent, status, updatedAt: new Date().toISOString() };
    this.agents.set(id, updated);
    void this.persist().catch(error => console.error('VTO agent persistence failed', error));
    return updated;
  }
}

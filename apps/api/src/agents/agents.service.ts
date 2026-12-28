import { Injectable, NotFoundException, BadRequestException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AgentStatus, CreateAgentInput, TradingAgent } from '@vto/contracts';
import { PAPER_SYMBOL_ALLOWLIST } from '@vto/trading-domain';
import { PersistenceService } from '../persistence/persistence.service';

@Injectable()
export class AgentsService implements OnModuleInit {
  private readonly agents = new Map<string, TradingAgent>();
  constructor(private readonly persistence: PersistenceService) {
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
      status: i === 4 ? 'PAUSED' : i === 2 || i === 6 ? 'WATCHING' : 'ACTIVE',
      riskBudgetUsd: input.riskBudgetUsd ?? 500, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }));
  }
  async onModuleInit(): Promise<void> {
    const saved = await this.persistence.load<TradingAgent[]>('agents.registry');
    if (saved?.length) { this.agents.clear(); saved.forEach(agent => this.agents.set(agent.id, agent)); }
    else await this.persist();
  }
  private persist(): Promise<void> { return this.persistence.save('agents.registry', this.list()); }
  list(): TradingAgent[] { return [...this.agents.values()]; }
  get(id: string): TradingAgent {
    const agent = this.agents.get(id);
    if (!agent) throw new NotFoundException(`Agent ${id} not found`);
    return agent;
  }
  create(input: CreateAgentInput): TradingAgent {
    if (!(PAPER_SYMBOL_ALLOWLIST as readonly string[]).includes(input.symbol)) throw new BadRequestException('Symbol is not supported in paper mode');
    const now = new Date().toISOString();
    const agent: TradingAgent = { id: `agent-${randomUUID()}`, ...input, status: 'PAUSED', riskBudgetUsd: input.riskBudgetUsd ?? 250, createdAt: now, updatedAt: now };
    this.agents.set(agent.id, agent);
    void this.persist().catch(error => console.error('VTO agent persistence failed', error));
    return agent;
  }
  setStatus(id: string, status: AgentStatus): TradingAgent {
    const agent = this.get(id);
    const updated = { ...agent, status, updatedAt: new Date().toISOString() };
    this.agents.set(id, updated);
    void this.persist().catch(error => console.error('VTO agent persistence failed', error));
    return updated;
  }
}

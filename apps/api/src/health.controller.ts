import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { SystemStatus } from '@vto/contracts';
import { Public } from './auth/public.decorator';
import { Roles } from './auth/roles.decorator';
import { OfficeService } from './office/office.service';
import { PersistenceService } from './persistence/persistence.service';
import { MarketDataService } from './market/market-data.service';
import { AutomationService } from './automation/automation.service';
import { OrdersService } from './orders/orders.service';
import { RiskService } from './risk/risk.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly office: OfficeService,
    private readonly persistence: PersistenceService,
    private readonly market: MarketDataService,
    private readonly automation: AutomationService,
    private readonly orders: OrdersService,
    private readonly risk: RiskService,
  ) {}

  @Public()
  @Get()
  getHealth(): SystemStatus {
    const marketHealthy = this.market.isFresh();
    const databaseReady = this.persistence.isEnabled();
    return {
      status: marketHealthy && databaseReady ? 'ok' : 'degraded',
      mode: 'PAPER',
      liveTradingEnabled: false,
      killSwitchActive: this.office.isKillSwitchActive(),
      uptimeSeconds: Math.floor(process.uptime()),
      storage: databaseReady ? 'POSTGRES' : 'IN_MEMORY',
    };
  }

  @Get('ready')
  async readiness() {
    const market = this.market.getSnapshot();
    const postgresReady = await this.persistence.checkHealth();
    const reconciliation = postgresReady ? await this.orders.reconcile('default-paper') : null;
    return {
      ready: postgresReady && this.market.isFresh() && reconciliation?.reconciled !== false,
      dependencies: {
        postgres: postgresReady ? 'ready' : 'unavailable',
        marketData: market.status === 'RUNNING' ? 'ready' : 'degraded',
        reconciliation: reconciliation ? (reconciliation.reconciled ? 'ready' : 'drift') : 'unavailable',
        reconciliationIssues: reconciliation?.issueCount ?? 0,
      },
      mode: 'PAPER',
      liveTradingEnabled: false,
    };
  }

  @Roles('OWNER','ADMIN')
  @Get('metrics')
  async metrics(@Res() response: Response): Promise<void> {
    const market = this.market.getSnapshot();
    const automation = this.automation.operationalMetrics();
    const runnerMetrics = automation.length ? automation : [{
      accountId: 'default-paper', running: false, cycles: 0, signals: 0, ordersSubmitted: 0,
    }];
    await Promise.all(runnerMetrics.map(runner => this.office.refreshAccount(runner.accountId)));
    const breakerViews = this.persistence.isEnabled()
      ? await Promise.all(runnerMetrics.map(async runner => ({ accountId: runner.accountId, view: await this.risk.listBreakers(runner.accountId) })))
      : [];
    const memory = process.memoryUsage();
    const lines = [
      '# HELP vto_up API process health.',
      '# TYPE vto_up gauge',
      'vto_up 1',
      '# HELP vto_paper_mode Trading mode is paper-only.',
      '# TYPE vto_paper_mode gauge',
      'vto_paper_mode 1',
      '# HELP vto_live_trading_enabled Live trading is intentionally disabled.',
      '# TYPE vto_live_trading_enabled gauge',
      'vto_live_trading_enabled 0',
      '# HELP vto_postgres_ready PostgreSQL persistence readiness.',
      '# TYPE vto_postgres_ready gauge',
      `vto_postgres_ready ${this.persistence.isEnabled() ? 1 : 0}`,
      '# HELP vto_market_data_fresh Whether public market data is fresh.',
      '# TYPE vto_market_data_fresh gauge',
      `vto_market_data_fresh ${this.market.isFresh() ? 1 : 0}`,
      '# HELP vto_market_ticks_total Sampled market ticks by symbol.',
      '# TYPE vto_market_ticks_total counter',
      ...market.quotes.map(quote => `vto_market_ticks_total{symbol="${quote.symbol}"} ${quote.tickCount}`),
      '# HELP vto_automation_running Whether an account paper runner is active.',
      '# TYPE vto_automation_running gauge',
      ...runnerMetrics.map(runner => `vto_automation_running{account_id="${escapePrometheusLabel(runner.accountId)}"} ${runner.running ? 1 : 0}`),
      '# HELP vto_automation_cycles_total Completed paper strategy cycles.',
      '# TYPE vto_automation_cycles_total counter',
      ...runnerMetrics.map(runner => `vto_automation_cycles_total{account_id="${escapePrometheusLabel(runner.accountId)}"} ${runner.cycles}`),
      '# HELP vto_automation_signals_total Strategy signals observed by each paper runner.',
      '# TYPE vto_automation_signals_total counter',
      ...runnerMetrics.map(runner => `vto_automation_signals_total{account_id="${escapePrometheusLabel(runner.accountId)}"} ${runner.signals}`),
      '# HELP vto_automation_orders_submitted_total Simulated paper orders submitted.',
      '# TYPE vto_automation_orders_submitted_total counter',
      ...runnerMetrics.map(runner => `vto_automation_orders_submitted_total{account_id="${escapePrometheusLabel(runner.accountId)}"} ${runner.ordersSubmitted}`),
      '# HELP vto_kill_switch_active Account paper kill switch state.',
      '# TYPE vto_kill_switch_active gauge',
      ...runnerMetrics.map(runner => `vto_kill_switch_active{account_id="${escapePrometheusLabel(runner.accountId)}"} ${this.office.isKillSwitchActive(runner.accountId) ? 1 : 0}`),
      '# HELP vto_risk_breaker_active Persisted risk breaker state by account and breaker.',
      '# TYPE vto_risk_breaker_active gauge',
      ...breakerViews.flatMap(({ accountId, view }) => view.breakers.map(breaker =>
        `vto_risk_breaker_active{account_id="${escapePrometheusLabel(accountId)}",breaker="${breaker.breaker}"} ${breaker.active ? 1 : 0}`)),
      '# HELP process_uptime_seconds Process uptime in seconds.',
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${Math.floor(process.uptime())}`,
      '# HELP process_resident_memory_bytes Resident memory in bytes.',
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${memory.rss}`,
      '# HELP process_heap_used_bytes V8 heap used in bytes.',
      '# TYPE process_heap_used_bytes gauge',
      `process_heap_used_bytes ${memory.heapUsed}`,
    ];
    response.setHeader('Content-Type','text/plain; version=0.0.4; charset=utf-8');
    response.send(lines.join('\n')+'\n');
  }
}

function escapePrometheusLabel(value: string): string {
  return value.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\n/g,'\\n');
}

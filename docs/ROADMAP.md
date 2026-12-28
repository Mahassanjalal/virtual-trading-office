# Roadmap & Status

## Milestone 0 — Foundation
- [x] Repository initialized; plan, architecture, safety and coding-agent guides committed.
- [ ] pnpm workspace, strict TS scaffold.
- [ ] CI format/lint/typecheck/test/build.
- [ ] Docker Compose PostgreSQL + Redis.
- [ ] Env template and secret hygiene.

## Milestone 1 — 3D Office (demo/paper only)
- [ ] Screenshot-inspired office, desks, avatars, screens, plants, camera.
- [ ] Responsive 3D, pixel ratio cap, 2D fallback.
- [ ] Trader labels, detail card, strategy and status.
- [ ] Shared wall dashboard, seeded demo metrics with explicit label.
- [ ] Activity feed and simulated event animations; no live trading.

## Milestone 2 — Agent domain/API
- [ ] Shared agent/strategy/signal/risk/order/position/portfolio/event contracts.
- [ ] NestJS modular API and validation.
- [ ] Agent lifecycle state machine and registry.
- [ ] WebSocket snapshots/events, reconnect and stale UI.
- [ ] Persistence and audit journal.

## Milestone 3 — Paper trading vertical slice
- [ ] Deterministic market replay and starter strategy runner.
- [ ] Independent risk engine with rejection reasons.
- [ ] Paper broker/order lifecycle, fees, slippage, fills/rejects.
- [ ] Ledger, portfolio snapshots, P&L, drawdown.
- [ ] E2E tests, idempotency, daily stop, kill switch.

## Milestone 4 — Backtesting/data
- [ ] Historical candles, quality checks, replay/backtest.
- [ ] Out-of-sample/walk-forward evaluation, benchmark, overfit caveats.
- [ ] Select asset class and market-data provider with owner.
- [ ] Provider contract tests, reconnect, gap repair, rate-limit handling.

## Milestone 5 — AI research/supervision
- [ ] Evidence-linked AI research/sentiment proposals only.
- [ ] Supervisor monitoring and human-approved allocation/config suggestions.
- [ ] Model cost tracking, prompt-injection defense, evaluation.
- [ ] Explainable journal and alerts.

## Milestone 6 — Shadow/live (explicitly gated)
- [ ] Provider selection, sandbox, shadow orders and reconciliation.
- [ ] Security/risk review, provider terms and legal assessment.
- [ ] Live stays disabled until all TRADING_SAFETY gates pass and owner explicitly approves.
- [ ] Small hard limits, allowlists, alerts, emergency stop and audit.

## Current status
Docs and initial repository setup only. No backend, trading engine, live feed, or real-money execution exists yet.
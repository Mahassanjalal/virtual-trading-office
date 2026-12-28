# Roadmap & Status

## Milestone 0 — Foundation
- [x] Repository initialized; product plan, architecture, safety policy, requirements, ADR, and coding-agent guides committed.
- [x] pnpm workspace and strict TypeScript React/Vite/R3F web scaffold.
- [x] Docker Compose PostgreSQL + Redis for upcoming backend work.
- [x] Environment template and gitignore secret hygiene.
- [ ] CI format/lint/typecheck/test/build workflow.

## Milestone 1 — 3D Office (demo/paper only)
- [x] First screenshot-inspired procedural office, eight desks, agent avatars, monitor screens and camera controls.
- [x] Agent labels/selection, trader profile, seeded demo dashboard and synthetic activity feed.
- [x] Persistent demo/synthetic warning and no live trading code.
- [ ] Polish scene with glass partitions/plants, richer agent states, mobile/2D fallback, reduced-motion/performance controls.
- [ ] Wire pause/resume and agent controls to real backend state (current controls are demo-only).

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
Planning, agent instructions, monorepo web scaffold, local database/cache compose services, and first 3D UI prototype are committed. No backend, real market feed, trading engine, or real-money execution exists yet. The UI uses synthetic client-side data only.

# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR, and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold, Docker Compose infra.
- [ ] GitHub Actions CI (intentionally removed at the owner's request; do not restore until asked).

## Milestone 1 — 3D Office
- [x] 3D office, agent desks, avatars, portfolio, activity feed and operator kill switch.
- [x] Frontend API integration for quotes, portfolio, events, agent controls and runner status.

## Milestone 2 — Backend API & market data
- [x] NestJS API, shared contracts, agent registry, paper-only order submission and risk checks.
- [x] Public Binance quote provider with stale-feed detection.
- [x] Binance OHLC provider, exchange candlesticks and Socket.IO live tick stream with reconnect/fallback.
- [x] Ordered PostgreSQL migration runner and transaction boundary.

## Milestone 3 — Transactional paper trading
- [x] Normalized repository for paper order writes, fill records, cash balances, ledger entries and positions.
- [x] Account-row locking and database-enforced account/idempotency uniqueness.
- [x] Portfolio hydration from normalized account balances and positions after restart.
- [x] Legacy JSONB balance/position/order backfill migration.
- [x] Durable account-level global kill switch checked under the order transaction lock.
- [ ] Replace remaining agent/event JSONB snapshots with normalized repositories.
- [ ] Multi-account persistence and account-scoped concurrency tests.
- [ ] Authentication, sessions, account isolation and RBAC before remote deployment.

## Milestone 4 — Realistic paper execution
- [x] Long-only immediate paper fills, idempotency, risk limits, fees, spread and slippage.
- [ ] Partial fills, pending/partial/filled/cancelled/rejected lifecycle, order-book depth/size impact and latency.
- [ ] Durable order reconciliation and database integration/concurrency tests.
- [ ] Operational metrics, structured logs, tracing and alerts.

## Milestone 5 — Backtesting/data
- [x] Historical candle backtest engine and manual OHLC import.
- [ ] Scheduled historical backfill, provider failover, gap repair and durable candle repository.
- [ ] Out-of-sample walk-forward evaluation, benchmark comparisons and overfit diagnostics.

## Milestone 6 — AI research/supervision
- [ ] Evidence-linked market research agents that create proposals only.
- [ ] Human approval/rejection workflow, immutable audit trail and explicit paper deployment action.
- [ ] Prompt-injection defense, tool allowlists, model cost tracking and evaluation.

## Milestone 7 — Broker sandbox / separately gated live execution
- [ ] Broker adapter interface and mock/sandbox integration with reconciliation.
- [ ] Shadow mode, capability flags, risk review, provider terms and legal assessment.
- [ ] Separate live execution service, disabled by default, with explicit owner approval, account-level allowlists, hard limits, human confirmation and emergency stop.
- [ ] No live order route until the above gates are reviewed and explicitly approved.

## Current status
This branch now has a normalized PostgreSQL transaction path for paper order/fill/ledger/position/balance writes when PostgreSQL is configured, with a single seeded paper account and a legacy-state backfill. Agent registry and events still use snapshots; the kill switch is persisted in the normalized account row and mirrored in the legacy snapshot. All orders remain immediate paper fills. Authentication/RBAC, partial fills, walk-forward evaluation, AI proposal governance, broker sandbox and separately gated live execution remain outstanding. Tests/build/typecheck/lint have not yet been run in this environment, so the branch is not validated or production-ready.

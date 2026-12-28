# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR, and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold, Docker Compose infra.
- [x] GitHub Actions CI restored for pull requests, branch pushes and manual dispatch.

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
- [x] Broker-independent internal paper execution adapter; no broker network path or credentials.
- [ ] Partial fills, pending/partial/filled/cancelled/rejected lifecycle, order-book depth/size impact and latency.
- [ ] Durable order reconciliation and database integration/concurrency tests.
- [ ] Operational metrics, structured logs, tracing and alerts.

## Milestone 5 — Backtesting/data
- [x] Historical candle backtest engine and manual OHLC import.
- [x] Scheduled Binance OHLC ingestion for supported intervals when PostgreSQL is configured.
- [x] Normalized PostgreSQL candle repository and provider-health status.
- [x] Walk-forward out-of-sample folds and buy-and-hold benchmark comparisons.
- [ ] Historical pagination/backfill, gap repair, provider failover and overfit diagnostics.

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
This branch has normalized PostgreSQL transaction paths for paper order/fill/ledger/position/balance writes and OHLC candles, scheduled public-data ingestion, walk-forward out-of-sample evaluation, benchmark comparisons, and a broker-free paper execution adapter. It remains a single seeded paper account. Agent registry and events still use snapshots; all orders remain immediate all-or-nothing paper fills. Authentication/RBAC, multi-account isolation, partial fills, AI proposal governance, provider failover, multi-instance WebSocket fan-out, monitoring and alerting remain outstanding. GitHub Actions is running build/typecheck/lint/tests; do not treat commits as validated until the latest run completes successfully.

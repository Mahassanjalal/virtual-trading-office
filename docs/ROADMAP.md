# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR, and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold, Docker Compose infra.
- [ ] GitHub Actions CI (intentionally removed at the owner's request; do not restore until asked).

## Milestone 1 — 3D Office
- [x] 3D office, agent desks, avatars, portfolio, activity feed and operator kill switch.
- [x] Frontend API integration for quotes, portfolio, events, agent controls and runner status.

## Milestone 2 — Backend API & trading domain
- [x] NestJS API, shared contracts, agent registry, paper-only order submission and risk checks.
- [x] Optional PostgreSQL JSONB snapshot persistence.
- [x] Public Binance quote provider with stale-feed detection.
- [x] Binance OHLC provider for BTC/ETH/SOL, 1m/5m/15m/1h/4h/1d, validated and persisted on-demand candle ingestion.
- [x] Exchange OHLC candlestick UI with symbol/timeframe selectors.
- [x] Socket.IO market namespace, normalized tick broadcast and browser reconnect/backoff with REST fallback.
- [ ] Normalized transactional PostgreSQL repositories and multi-instance concurrency.
- [ ] Authentication, account isolation and RBAC before remote deployment.

## Milestone 3 — Paper trading vertical slice
- [x] Long-only paper order simulation, idempotency, risk limits, fees, spread and slippage.
- [ ] Partial fills, pending/partial/filled/cancelled/rejected lifecycle, order-book depth/size impact and latency.
- [ ] Durable account/position/ledger reconciliation and concurrency tests.
- [ ] Operational metrics, structured logs, tracing and alerts.

## Milestone 4 — Backtesting/data
- [x] Historical candle backtest engine and manual OHLC import.
- [ ] Scheduled historical backfill, provider failover, gap repair and durable candle repository.
- [ ] Out-of-sample walk-forward evaluation, benchmark comparisons and overfit diagnostics.

## Milestone 5 — AI research/supervision
- [ ] Evidence-linked market research agents that create proposals only.
- [ ] Human approval/rejection workflow, immutable audit trail and explicit paper deployment action.
- [ ] Prompt-injection defense, tool allowlists, model cost tracking and evaluation.

## Milestone 6 — Broker sandbox / separately gated live execution
- [ ] Broker adapter interface and mock/sandbox integration with reconciliation.
- [ ] Shadow mode, capability flags, risk review, provider terms and legal assessment.
- [ ] Separate live execution service, disabled by default, with explicit owner approval, account-level allowlists, hard limits, human confirmation and emergency stop.
- [ ] No live order route until the above gates are reviewed and explicitly approved.

## Current status
This branch now includes public Binance ticker quotes, on-demand historical OHLC ingestion, exchange candlesticks and a reconnecting Socket.IO market stream. Orders remain paper-only. PostgreSQL JSONB snapshots are still used by current services; normalized transactions, identity/security, partial fills, walk-forward evaluation, AI proposal governance, broker sandbox and separately gated live execution are still outstanding. Tests/build/typecheck/lint have not yet been run in the current environment, so this branch is not validated or production-ready.

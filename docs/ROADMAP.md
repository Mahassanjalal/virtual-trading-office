# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR, and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold, Docker Compose infra.
- [ ] GitHub Actions CI (intentionally removed at the owner's request; do not restore until asked).

## Milestone 1 — 3D Office (demo/paper only)
- [x] First screenshot-inspired procedural office with eight desks, avatars, labels and camera.
- [x] Synthetic dashboard, trader profile, activity feed and visible safety warnings.
- [ ] Polish scene, responsive 2D fallback, accessibility and performance.
- [x] Connect 3D office to API agent, portfolio and event data with 5-second refresh.
- [x] Route the office global stop/resume control to the API paper kill switch when connected.

## Milestone 2 — Backend API & trading domain (in progress)
- [x] Shared TypeScript contracts for agents, proposals, orders, risk, portfolio, events and status.
- [x] NestJS API with health, agent registry/list/create/status routes.
- [x] Paper-only order submission, idempotency key handling, simulated fills and fees.
- [x] Central deterministic risk gate, symbol allowlist, max order notional, daily order cap, daily realized-loss stop, and kill switch.
- [x] In-memory portfolio ledger, positions, average entry, fee tracking and event journal.
- [x] DTO validation, CORS dev setup, API/domain unit test coverage for risk and paper order flow.
- [x] API docs.
- [ ] GitHub Actions CI (intentionally removed at the owner's request; do not restore until asked).
- [x] Optional PostgreSQL JSONB snapshot persistence and initial migration for agent, order, portfolio, event, and market state.
- [ ] Normalize trading entities and add transaction-safe persistence / multi-instance concurrency controls.
- [ ] Authentication/authorization before remote deployment.
- [x] Frontend API integration for quotes, portfolio, events, agent controls, and runner status.
- [ ] WebSocket feed.

## Milestone 3 — Paper trading vertical slice
- [x] Simplified paper fill simulation with fixed spread and adverse slippage.
- [ ] Partial fills, order lifecycle states, depth/size impact and latency model.
- [ ] Robust account valuation from market mark prices and unrealized P&L.
- [ ] Strategy runner and event-driven agent scheduler.
- [ ] Daily reset/timezone rules, reconciled risk and full risk config.
- [ ] API/E2E tests, concurrency/idempotency tests and observability.

## Milestone 4 — Backtesting/data
- [x] Pure historical candle backtest engine with next-open fills, configurable fees/slippage, long-only sizing, drawdown, win-rate, profit-factor and exposure metrics.
- [x] Public Binance quote provider adapter with 5-second polling and explicit provider health.
- [ ] External historical OHLC provider adapters and scheduled ingestion.
- [x] Validated manual historical OHLC candle import/storage API with deduplication and bounded retention.
- [x] Persisted latest 50 backtest run summaries/results and list endpoint.
- [x] Validated paper-only backtest API accepting caller-supplied OHLC candles.
- [x] Web backtest panel with editable sample candles and core performance metrics.
- [ ] Out-of-sample/walk-forward evaluation, benchmark, overfit caveats.
- [ ] Owner chooses asset class and market-data provider.
- [ ] WebSocket streaming, provider contract tests, reconnect/backoff, gap repair and rate-limit handling.

## Milestone 5 — AI research/supervision
- [ ] Evidence-linked research and sentiment proposals only.
- [ ] Supervisor monitoring, human-approved allocation/config suggestions.
- [ ] Model cost tracking, prompt-injection defense and evaluation.

## Milestone 6 — Shadow/live (explicitly gated)
- [ ] Provider selection, sandbox, shadow proposals and reconciliation.
- [ ] Security/risk review, provider terms and legal assessment.
- [ ] Live remains disabled until all safety gates pass and owner explicitly approves.
- [ ] Low hard limits, allowlists, alerts, emergency stop and audit.

## Current status
Foundation, docs, 3D UI, shared contracts, NestJS API, synthetic market data, deterministic strategy runner, optional PostgreSQL JSONB snapshots, paper ledger, risk checks, spread/slippage-aware simulated fills, per-agent paper analytics, manual historical candle import/storage, saved backtest runs, and a backtest API/UI are implemented on the feature branch. Binance public quote polling and a sampled live price chart are now implemented on the new feature branch. Historical OHLC provider ingestion, normalized/transaction-safe order persistence, authentication, WebSockets, partial fills, walk-forward evaluation, AI research, broker/exchange execution, and live trading remain unimplemented. This is an automated synthetic-paper prototype, not yet a production-ready platform; simulated performance is not evidence of profitability.

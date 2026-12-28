# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR, and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold, Docker Compose infra.
- [x] CI workflow configured for build/typecheck/tests/lint/Compose validation.
- [ ] Verify first GitHub Actions run and address any failures.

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
- [x] API docs and GitHub Actions workspace CI workflow.
- [ ] PostgreSQL/Prisma persistence and migrations (current state resets on API restart).
- [ ] Authentication/authorization before remote deployment.
- [ ] WebSocket feed and frontend API integration.

## Milestone 3 — Paper trading vertical slice
- [ ] Realistic fill simulation, spread/slippage, partial fills and order states.
- [ ] Robust account valuation from market mark prices and unrealized P&L.
- [ ] Strategy runner and event-driven agent scheduler.
- [ ] Daily reset/timezone rules, reconciled risk and full risk config.
- [ ] API/E2E tests, concurrency/idempotency tests and observability.

## Milestone 4 — Backtesting/data
- [ ] Historical candles, quality checks, replay/backtest.
- [ ] Out-of-sample/walk-forward evaluation, benchmark, overfit caveats.
- [ ] Owner chooses asset class and market-data provider.
- [ ] Provider contract tests, reconnect, gap repair, rate-limit handling.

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
Foundation, docs, initial 3D UI, shared contracts, NestJS API scaffold, in-memory paper ledger, deterministic risk checks, and order/agent endpoints are committed. No market-data provider, autonomous strategy runner, persistent database, or real-money execution is implemented. All paper fills are simulated at the proposal limit price and are not evidence of trading profitability.

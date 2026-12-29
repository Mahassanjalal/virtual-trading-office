# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold and Docker Compose infrastructure.
- [x] GitHub Actions CI for pull requests, pushes to `main` and manual dispatch.

## Milestone 1 — 3D Office
- [x] 3D office, agent desks, avatars, portfolio, activity feed and operator kill switch.
- [x] Frontend API integration for quotes, portfolio, events, agent controls and runner status.
- [x] Routed web app with a shared account data provider: AI Trading Floor is the home page; Dashboard, Market, Orders, Agents, Research, Backtests, Team and Risk & Safety are separate pages.
- [x] Animated 3D floor: agents walk to colleagues to talk, show speech bubbles, react to paper fills/rejections/policy/kill-switch events, typing and idle motion, camera presets (overview, follow, top), wall displays, live floor-talk thread with event tab, 2D fallback view and reduced-motion handling.

## Milestone 2 — Backend API & market data
- [x] NestJS API, shared contracts, agent registry, paper-only order submission and risk checks.
- [x] Public Binance quote provider with stale-feed detection.
- [x] Binance OHLC provider, exchange candlesticks and Socket.IO public market tick stream with reconnect/fallback.
- [x] Ordered PostgreSQL migration runner and transaction boundary.
- [x] Scheduled candle ingestion, bounded gap repair and secondary public endpoint fallback.

## Milestone 3 — Transactional multi-account paper trading
- [x] Normalized PostgreSQL repositories for orders, fills, balances, ledger entries, positions, agents and event journal.
- [x] Account-row locking and database-enforced account/idempotency uniqueness.
- [x] Account-keyed office portfolio, position, fee, P&L, event and kill-switch state.
- [x] Repeatable-read portfolio refresh before risk decisions, order commits/replays, portfolio responses and automation cycles.
- [x] Owner-only account provisioning, account membership selection, assignment/revocation and global login identity uniqueness.
- [x] PostgreSQL-backed bearer sessions, brute-force throttling, membership role resolution and route-level RBAC.
- [x] Account-scoped order caches, backtest histories, event reads and normalized order reconciliation.
- [x] PostgreSQL integration tests for cross-account isolation, idempotency, kill-switch separation and concurrent cash reservations.
- [ ] Failure-injection coverage for account membership revocation during active concurrent requests.
- [ ] Agent strategy config edit/version history UI and independent approval of AI-proposed config before it can be applied.

## Milestone 4 — Realistic paper execution
- [x] Long-only immediate paper fills, idempotency, risk limits, fees, spread and slippage.
- [x] Strategy-specific validated parameters stored on each agent; automation and backtests share the same deterministic evaluator; parameter schema version is persisted.
- [x] Role-gated config patch increments version and atomically stores immutable config history plus audit event; account-scoped history endpoint and dashboard editor/history view are available.
- [x] Broker-independent internal paper execution adapter; no broker network path or credentials.
- [x] GTC pending orders, partial/filled/cancelled/rejected states, transactional fill accounting and deterministic partial-liquidity matcher.
- [x] Database order lifecycle reconciliation across all paper accounts and independent account ledger reconciliation (`GET /orders/reconciliation`) with readiness/order fail-closed on drift.
- [x] Extended deterministic risk context: market freshness, exposure caps, drawdown, rolling order-rate and execution-error breakers.
- [x] Editable per-account risk policy persisted in PostgreSQL (`vto_account_risk_policies`, `GET/PATCH /risk/policy`), versioned and audited, with an owner/admin policy editor on the Risk & Safety page.
- [x] Order submit, resting-order submit and pending-order fill transactions re-evaluate the full extended risk context from locked database state (account balance row lock, positions, policy, rolling order window, mark prices) and store the final decision.
- [x] Deterministic tests for kill-switch vs submit, kill-switch vs fill, fill vs cancel, stop vs in-flight automation cycle, policy changes blocking a fill, and reconciliation fail-closed order submission.
- [ ] Order-book depth/size impact, queue priority, latency simulation and broader failure injection (membership revocation under load, concurrent sells/reservations, database failover).
- [x] Multiple concurrent account automation loops within one API process, each with its own runner state, timer and PostgreSQL advisory lease.

## Milestone 5 — Backtesting and data
- [x] Historical candle backtest engine and manual OHLC import.
- [x] Scheduled Binance OHLC ingestion for supported intervals when PostgreSQL is configured.
- [x] Normalized PostgreSQL candle repository and provider-health status.
- [x] Walk-forward out-of-sample folds and buy-and-hold benchmark comparisons.
- [x] Scheduled gap repair (up to 1,000 candles per run) and secondary public endpoint fallback.
- [x] Account-scoped saved backtest history.
- [ ] Deep historical pagination/backfill and overfit diagnostics.

## Milestone 6 — AI research and supervision
- [x] Human-authored proposals, independent approval/rejection and append-only audit trail.
- [x] Allowlisted OpenAI-compatible generation provider with strict schema validation, timeout, response cap and redirect rejection.
- [x] Evidence-index validation, provider/model allowlists, token usage and configurable estimated-cost audit.
- [x] AI generation always creates a `PROPOSED` item; independent human approval and explicit paper deployment remain mandatory.
- [x] Deployment atomically creates a PAUSED agent and marks the approved proposal deployed; unsupported strategy names are rejected.
- [ ] Evidence retrieval/verification pipeline, prompt red-team/evaluation harness, model quality evaluation and multi-provider failover.
- [x] Per-account daily and concurrent AI generation budgets with PostgreSQL advisory-lock reservation and token/cost audit.
- [ ] Multi-provider failover and research output calibration.

## Milestone 7 — Operational readiness
- [x] Readiness endpoint, Prometheus-format process/application metrics and PostgreSQL LISTEN/NOTIFY market fan-out.
- [x] Per-account distributed automation advisory leases and operator-started/restart-stopped runner lifecycle.
- [x] Account-labeled Prometheus automation and kill-switch metrics for concurrent runners.
- [ ] Structured logging, distributed tracing, alert routing and SLO dashboards.
- [ ] Private account-event WebSocket delivery if private streaming is introduced; current socket feed is public market data only.

## Execution boundary
The application remains a paper-trading simulation. No broker adapter, broker credentials, real-money order route or live execution service is implemented. `LIVE_TRADING_ENABLED=false` is mandatory. Simulated results are not evidence of profitability or future performance.

## Current status
The multi-account paper trading, AI research generation, account API outage guard, configurable strategy evaluator, extended risk context, editable per-account risk policy, locked-transaction risk re-evaluation on submit and fill, account ledger reconciliation and the routed multi-page web app with the animated AI Trading Floor are complete. On the local PostgreSQL-backed run: typecheck, lint (0 errors, 6 existing `any` warnings in `research.service.ts`), domain tests (23), API tests (69, including PostgreSQL integration) and web tests (3) pass, and the web build succeeds. The app was run with the API, web dev server and embedded PostgreSQL; the admin login, every page, floor talk, start/stop bots, kill switch/resume and policy save were checked in a browser. CI is removed at the owner's request and was not run. Remaining gaps: persisted breaker state across restarts, order-book realism, membership-revocation and more failure-injection tests, agent decision-trace/archive flows, evidence verification, structured logging, tracing and backup/restore drills.

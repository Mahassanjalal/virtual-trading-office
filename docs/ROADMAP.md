# Roadmap & Status

## Milestone 0 — Foundation
- [x] Product plan, architecture, safety policy, requirements, ADR and coding-agent guides.
- [x] pnpm workspace, strict TypeScript React/Vite/R3F web scaffold and Docker Compose infrastructure.
- [x] GitHub Actions CI for pull requests, pushes to `main` and manual dispatch.

## Milestone 1 — 3D Office
- [x] 3D office, agent desks, avatars, portfolio, activity feed and operator kill switch.
- [x] Frontend API integration for quotes, portfolio, events, agent controls and runner status.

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
- [ ] Failure-injection coverage for account membership revocation during active concurrent requests.\n- [ ] Agent strategy config edit/version history UI and independent approval of AI-proposed config before it can be applied.

## Milestone 4 — Realistic paper execution
- [x] Long-only immediate paper fills, idempotency, risk limits, fees, spread and slippage.\n- [x] Strategy-specific validated parameters stored on each agent; automation and backtests share the same deterministic evaluator; parameter schema version is persisted.\n- [x] Role-gated config patch increments version and atomically stores immutable config history plus audit event; account-scoped history endpoint and dashboard editor/history view are available.
- [x] Broker-independent internal paper execution adapter; no broker network path or credentials.
- [x] GTC pending orders, partial/filled/cancelled/rejected states, transactional fill accounting and deterministic partial-liquidity matcher.
- [x] Database order lifecycle reconciliation across all paper accounts.
- [ ] Order-book depth/size impact, queue priority, latency simulation and stronger partial-fill/cancel race failure injection.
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
- [x] AI generation always creates a `PROPOSED` item; independent human approval and explicit paper deployment remain mandatory.\n- [x] Deployment atomically creates a PAUSED agent and marks the approved proposal deployed; unsupported strategy names are rejected.
- [ ] Evidence retrieval/verification pipeline, prompt red-team/evaluation harness, model quality evaluation and multi-provider failover.\n- [x] Per-account daily and concurrent AI generation budgets with PostgreSQL advisory-lock reservation and token/cost audit.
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
The multi-account paper trading, AI research generation, account API outage guard, and configurable strategy evaluator changes are on draft PR #3. Latest prior CI run #232 passed build, typecheck, lint and PostgreSQL 16-backed tests before the functional audit/config changes. CI must rerun against the latest commits; do not consider these newest changes validated until that run succeeds. No PR is merged by this work.

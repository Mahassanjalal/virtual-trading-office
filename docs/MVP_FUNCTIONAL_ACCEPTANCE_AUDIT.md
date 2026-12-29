# MVP Functional Acceptance Audit

**Scope:** feature-by-feature readiness review of the Virtual Trading Office MVP against `docs/PROJECT_PLAN.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/ARCHITECTURE.md` and `docs/TRADING_SAFETY.md`.

**Boundary:** paper trading only. No broker adapter, credentials, live order path or real-money execution. `LIVE_TRADING_ENABLED=false` remains mandatory.

## MVP definition of done

The MVP is complete only when the following critical journeys pass end-to-end on a clean local setup with PostgreSQL:

1. **Bootstrap and sign-in:** first owner is safely provisioned, password/session authentication works, expired/revoked sessions return to sign-in, role checks are enforced, and account selection never leaks data.
2. **Market data:** public provider and simulated fallback are clearly distinguished; provider errors, stale quotes, timestamp/order validation and recovery are visible; automation refuses stale or unavailable prices.
3. **Agent lifecycle:** owner/operator can create, inspect, pause, resume and stop an agent; strategy and risk configuration are validated, persisted, versioned and audited; status survives restart.
4. **Signal-to-order:** deterministic strategy signal includes reason and config version; risk engine independently approves/rejects; duplicate requests are idempotent; order/fill/rejection and audit events are linked.
5. **Paper execution/accounting:** market and resting orders support partial fills, cancel, reject and reconciliation; buy/sell reservations prevent overcommit; cash, fees, average entry, realized/unrealized P&L, equity and positions reconcile from normalized records after restart and under concurrency.
6. **Risk controls:** per-order, per-agent, per-symbol, account-wide exposure, daily loss/drawdown, order-rate, stale-data and error breakers are enforced in the backend; account/global kill switch is atomic, persistent, cancels open orders and prevents all further fills/orders until explicit resume.
7. **Automation:** operator start is required; restart leaves it stopped; runner is single-instance per account; stop/kill-switch/stale-data/error handling prevents late orders from in-flight cycles.
8. **Portfolio and journal:** every displayed metric is API/database-backed, account scoped and reconciled; rejected orders explain why; event and audit history are queryable and paginated.
9. **Backtesting:** same versioned strategy/config as paper runner, deterministic replay, chronological no-lookahead fills, realistic costs, benchmark and out-of-sample folds; assumptions and limitations are explicit.
10. **Research governance:** AI/human drafts remain inert; evidence is retrieved/verified or marked unverified; approval is independent; approved strategy/config is backtested and risk-validated before deployment; deploy creates a paused agent; separate operator activation/start required.
11. **Frontend integrity:** no fabricated balances/P&L/orders/events when authenticated API is offline; loading, empty, stale, error and expired-session states are distinct; dangerous controls are disabled when server state is unavailable; 3D scene has accessible 2D/list fallback.
12. **Local operation:** documented install, migrations, bootstrap, provider selection, health/readiness, backup/restore, shutdown and recovery work on a clean machine; secrets never ship to browser or logs.

## Current coverage

| Feature area | Current implementation | MVP status / gap |
|---|---|---|
| Workspace / local setup | pnpm, Docker Compose, NestJS, React/Vite/Three.js, PostgreSQL migrations | **Partial:** clean-machine smoke run, migration rollback/recovery and full environment validation need verified acceptance |
| Office / dashboard | Routed pages (AI Trading Floor home, Dashboard, Market, Orders, Agents, Research, Backtests, Team, Risk & Safety), shared account data provider, animated 3D office with walking/talking agents, speech bubbles, floor-talk thread, event reactions, camera presets, 2D fallback | **Improved:** browser E2E across roles/outage states and persisted agent decision traces still missing |
| Authentication / RBAC | scrypt, opaque DB sessions, membership-bound account, owner/admin/operator/researcher/viewer roles, login throttling | **Implemented with gaps:** expired session UX, session/account-switch edge cases and concurrent revocation failure-injection need tests |
| Account isolation | normalized account state, account-scoped queries, membership validation and automation leases | **Implemented with gaps:** stress/failure tests across concurrent API calls and account-specific caches are not exhaustive |
| Market data | public Binance polling, candles, gap repair, secondary URL, socket fan-out, stale checks | **Partial:** deeper pagination/backfill, deterministic provider contract/failover tests, timestamp/market-hours semantics and user-facing degraded-state UX |
| Agents / strategies | CRUD basics, status lifecycle, eight built-in deterministic strategy names, bounded strategy parameters stored on agents and consumed by automation/backtest evaluator; config version 1 is persisted | **Partial:** delete/archive, decision trace and agent performance detail incomplete; agent config editor and revision history UI are now present |
| Risk / kill switch | editable per-account policy persisted and audited; persisted breakers with operator reset, history, audit and `PERSISTED_BREAKER_ACTIVE` reason; locked submit/fill re-evaluation; kill-switch and breaker race tests | **Implemented with gaps:** browser E2E covers roles and offline panic controls (8/8 passed); a dedicated breaker-reset E2E and production alerting remain |
| Orders / paper execution | immediate simulated fills, GTC/partial lifecycle, cancellation, fee/ledger transactions, account blotter | **Improved:** deterministic five-level synthetic order book with participation, ladder walk, partial fills, dust sweep and restart recovery. Queue priority/latency and real depth remain simplified |
| Portfolio / accounting | normalized balance, fill, ledger, position and snapshot refresh | **Improved:** reconciliation invariants and restart/concurrency coverage; deeper mark-to-market edge-case fixtures remain |
| Automation | operator start/stop, account timers, advisory locks, stale-data and kill-switch stop, persisted run generation invalidating in-flight orders/fills after stop, restart-stopped | **Largely implemented:** full browser runner E2E pending |
| Backtesting | candle replay, next-candle open, costs, walk-forward, benchmark, saved runs | **Partial:** deterministic shared evaluator/config; long-run fixtures and overfit diagnostics missing |
| AI research | provider allowlist, schema validation, usage budgets, independent review, paused deployment, evidence reachability checks and deploy schema/budget/smoke validation | **Improved:** prompt red-team/evaluation and provider failover absent |
| Observability / operations | readiness, Prometheus metrics, DB fan-out, structured JSON request logs with request ids, breaker metric, alert examples, verified logical backup/restore drill | **Improved:** distributed tracing, alert routing, SLO dashboards and scheduled off-site backups |
| CI / test suite | local build/typecheck/lint/unit and PostgreSQL integration tests; Playwright specs for roles/offline/session | **Improved:** CI removed at owner request; Playwright suite (8 specs) passes locally via `scripts/run-e2e.sh` |

## Critical completion sequence

- [x] Prevent authenticated dashboard from presenting seeded demo balances, agents, events or local kill-switch state when API is disconnected; expired/revoked session returns to login.
- [x] Add bounded, typed strategy parameters to agent creation, persistence and shared automation/backtest evaluator (initial config version persisted).
- [x] Add API config-edit/version history and audit each config revision.
- [x] Add config-edit/version-history UI backed by account-scoped immutable revisions.
- [x] Independently approve AI-proposed config before activation; deploy now validates parameters, budget and a smoke backtest and stores the mapped config on a PAUSED agent.
- [x] Expanded deterministic risk checks to symbol/portfolio/agent exposure, drawdown, stale data, order-rate and execution-error breakers. Per-account editable risk policy is persisted, audited and re-evaluated from locked DB state in submit, pending-order submit and fill transactions; breakers are persisted with operator reset, history, audit and restart survival.
- [x] Add deterministic kill-switch/fill/submit race tests, stop-vs-cycle tests, policy-vs-fill tests, reconciliation fail-closed tests, membership revocation races, concurrent sells/reservations and restart recovery.
- [x] Added an independent reconciliation evaluator, PostgreSQL repository snapshot check (`GET /orders/reconciliation`), readiness drift failure and order-submission fail-closed guard, with integration coverage for injected cash drift.
- [x] Agent creation, config editing, recent config revision history and backtest parameter editing are now present in the dashboard for authorized roles.
- [x] OWNER/ADMIN member management UI now supports user provisioning, adding existing users, listing members and revocation.
- [x] Complete remaining operator journeys: risk settings, breaker reset/history, provider degraded banner, audit search and agent decision traces.
- [x] Add evidence reachability verification with explicit VERIFIED/UNREACHABLE/INVALID labels; require schema, budget and smoke-backtest validation before deployment.
- [x] Complete local restart/recovery smoke tests and a verified logical backup/restore drill. Playwright owner/operator/viewer specs pass (8/8) using the local library setup script.
- [x] Add structured redacted logs, request-id correlation, alert-rule examples and a backup/restore drill runbook.

## Validation rule

A feature marked implemented in README/roadmap is not considered MVP-complete until the backend behavior, persistent state, UI journey, authorization, failure modes and tests are all demonstrated. Keep known limitations visible; do not label the MVP 100% verified without running the clean local acceptance suite.

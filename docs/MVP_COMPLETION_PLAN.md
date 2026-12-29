# Virtual Trading Office — MVP Completion Plan

**Baseline reviewed:** draft PR #3, `feat/account-isolation-and-provisioning` at `5002485f6786ebb99dd78d6d4c71592abebfd86`.
**Scope:** private multi-account paper-trading MVP. No broker credentials, broker adapter, real-money execution or live order route. Keep `LIVE_TRADING_ENABLED=false`.

This plan is a functional audit, not a claim that all workflows currently pass. A feature is complete only after its UI/API/domain/database behavior, authorization, failure recovery and automated acceptance coverage agree.

## Current implemented surface

- React/Vite/Three.js trading office and account dashboard; NestJS modular API; shared TypeScript contracts; pnpm workspace; Docker Compose and ordered PostgreSQL migrations.
- Account provisioning and account-bound sessions; membership-derived roles, route-level RBAC, password hashing, session expiry/revocation and database-backed login throttling.
- Public Binance quote/candle ingestion, provider health, stale-feed guard, bounded gap repair, fallback endpoint, Socket.IO public market ticks and PostgreSQL fan-out.
- Account-scoped agent registry, eight deterministic strategy families, validated/versioned parameters, pause-before-edit and immutable config history/audit.
- Transactional paper market/GTC orders, fills, partial-fill lifecycle, cancellation, cash/position/ledger updates, account idempotency, order-state reconciliation and persistent account kill switch.
- Operator-started account automation with distributed advisory lease, restart-stopped behavior and stop-and-wait API; shared deterministic strategy evaluator for automation and backtesting.
- Backtests, saved run history, walk-forward folds and benchmark; AI-assisted research proposal generation with provider/model allowlists, budgets, audit, independent approval and paused paper-agent deployment.
- Basic readiness and Prometheus metrics; CI #318 was reported green for build, typecheck, lint, domain/API/PostgreSQL/web API tests on the recorded PR head.

## Functional readiness by user journey

| Journey | Current status | Remaining acceptance work |
|---|---|---|
| Clean install, bootstrap owner, sign in/out | Partial | Fresh DB setup, migration failure/retry, owner bootstrap idempotency, password/session boundary and restore smoke test |
| Create/select paper account, manage members/roles | Partial | Concurrent membership revocation and active-request failure injection; verify no cross-account leakage across every endpoint/cache/socket |
| Market data → quote/chart/provider health | Partial | Deterministic provider contract/failover tests, deep backfill, stale/recovery UI and invalid/out-of-order provider data tests |
| Create agent → inspect → pause/configure/version → resume/stop | Partial | Full detail/decision trace, archive/delete semantics, persisted lifecycle/restart acceptance and 2D accessible agent list |
| Strategy signal → risk → order → fill/reject → journal | Partial | Risk coverage expansion, reason/config-version trace linking, duplicate/concurrent submit tests and UI visibility of all terminal states |
| GTC order → partial fills → cancel or complete | Partial | Reservation/accounting invariants across concurrent fills/cancel, kill switch, and account membership changes; explicit fill-vs-cancel race tests |
| Portfolio/equity/P&L/fees/positions | Partial | Independent reconciliation of fills↔ledger↔cash↔positions; mark-price restart semantics; realized/unrealized and fee edge cases |
| Automation start/stop/restart/kill switch | Largely complete | A persisted run generation invalidates an in-flight cycle at the locked transaction (`AUTOMATION_STOPPED`); tests cover stale automation orders and fills. Remaining: browser E2E on the full runner journey. |
| Risk settings and breakers | Largely complete | Per-account policy plus persisted breakers with operator reset, history, audit and a UI panel; active breakers survive restart and block orders/fills. Remaining: broader production alerting/SLO work. |
| Backtest and compare results | Partial | Validate same config/evaluator as paper runner, chronological/no-lookahead/cost fixtures, long-run and edge-case tests, explicit data-quality and overfit caveats |
| AI research → review → validate → deploy paused | Mostly complete | Evidence URLs are reachability-checked (HTTPS only, no redirects, private hosts blocked); deploy validates the strategy schema, risk budget and a deterministic smoke backtest before creating a PAUSED agent with mapped parameters. Remaining: prompt red-team/evaluation and provider failover. |
| Authenticated dashboard under outage/empty/stale conditions | Improved, E2E authored | Routed pages, offline overlay, empty states, a degraded-feed banner and a 2D floor fallback exist. Playwright specs cover roles, outage and session failure but could not run in this VM (missing browser system libraries). |
| Operations, monitoring and recovery | Improved | Structured redacted request logs with request ids, breaker metrics, alert examples and a runnable logical backup/restore drill (`docs/OPERATIONS.md`). Remaining: distributed tracing, alert routing, SLO dashboards and scheduled off-site backups. |

## Prioritized execution plan

### P0 — Trading correctness and safety (blocker)
1. Build independent reconciliation/invariant checks for order quantity and fill sum, weighted fill price, fees, ledger cash deltas, account cash, positions, and sellable/reserved quantities. Fail loudly and surface an account-scoped health result rather than silently displaying inconsistent numbers.
2. Expand the deterministic risk engine and persisted account policy: per-order/per-agent/per-symbol/account exposure; daily realized+unrealized loss and drawdown; order count/rate; stale market data; repeated execution/provider errors; cooldowns and breaker state. Enforce again inside the locked transaction, not only against an in-memory preflight snapshot.
3. Add deterministic race/failure tests for submit-vs-kill-switch, fill-vs-kill-switch, partial-fill-vs-cancel, stop-vs-in-flight cycle, concurrent idempotency, concurrent sells/reservations and membership revoke-vs-request. Transaction/DB state is the final authority.
4. Verify restart recovery from normalized records and ensure runner never auto-starts, kill switch stays active, open orders do not unexpectedly resume, and account state reconciles before trading is enabled.

### P1 — Main operator journey completion
5. Complete account and agent detail: decision trace, strategy/config version, risk decisions/reasons, order lifecycle, fills/fees, positions, P&L and provider/runner health.
6. Complete risk policy UI, order blotter filters/pagination, audit journal search/detail and provider degraded-state display.
7. Add an accessible 2D office/agent list fallback and consistent loading, empty, stale, error, offline and expired-session states.
8. Add browser E2E tests for OWNER, ADMIN, OPERATOR, RESEARCHER and VIEWER journeys, including negative authorization and cross-account checks.

### P2 — Research, data and operational quality
9. Add deep historical pagination/backfill, deterministic provider contract/failover tests and clear data provenance/quality indicators.
10. Verify research evidence URLs or mark them unverified; add model/prompt evaluation and red-team fixtures; make strategy parameters explicit, validated and linked to backtest/risk approval before paused deployment.
11. Add structured secret-redacted logs, trace IDs, alert rules/SLOs, backup/restore docs and clean-install/recovery drills.

## Release gates (must all pass)

- [ ] Fresh clone + documented environment + migrations + bootstrap owner + sign-in works.
- [ ] OWNER provisions two accounts and assigns users; each role sees only permitted account data and actions.
- [ ] Agent create/config/version/pause/resume/stop survives restart and is audited.
- [ ] Duplicate and concurrent order requests cannot double debit, double fill or oversell.
- [ ] Partial fill, cancel and kill switch are race-safe; no fill can commit after the kill-switch transaction wins.
- [ ] All risk limits/breakers reject at boundary and remain enforced under concurrent requests.
- [ ] Independent reconciliation passes after normal flows, failure injection and restart; readiness fails on invariant drift.
- [ ] Automation is explicitly operator-started, single-runner per account, stop waits for active cycle, and restart leaves it stopped.
- [ ] Backtest is deterministic, no-lookahead, cost-aware and uses the same strategy config/evaluator.
- [ ] AI proposals remain inert until independent approval; deployment creates a PAUSED agent and never starts trading.
- [ ] Browser E2E passes owner/operator/viewer and failure/offline journeys; no fake account state appears when API is unavailable.
- [ ] Backup/restore, logs/alerts and operational recovery are demonstrated on a clean environment.
- [ ] Build, typecheck, lint, unit and PostgreSQL integration tests pass on the final release commit; no claim of 100% correctness without this run.

## Implementation progress (2026-12-29)

- [x] Extend the deterministic risk decision contract with explicit reason codes for stale data, malformed risk snapshots, symbol/portfolio/agent exposure, drawdown, order-rate and repeated execution-error breakers.
- [x] Add optional risk-context inputs and deterministic unit coverage for boundary rejection. **These new optional dimensions are not yet populated from persisted account policy/runtime snapshots; this is domain-engine groundwork, not end-to-end enforcement.**
- [x] Add a pure, independent paper-ledger reconciliation evaluator and tests for order/fill quantity, order fees/status, cash-ledger and position-quantity consistency, plus invalid numeric state.
- [x] Wire reconciliation evaluator to PostgreSQL normalized order/fill/ledger/balance/position records and expose an account-scoped report (`GET /orders/reconciliation`); readiness fails on drift and paper order submission fails closed on unreconciled accounts. Covered by a PostgreSQL integration test that injects cash drift.
- [x] Populate the extended risk context (market freshness, symbol/portfolio/agent exposure from the refreshed snapshot, drawdown, rolling order-rate and execution-error window). Limits are reviewed prototype constants in `@vto/trading-domain`.
- [x] Persist and load editable per-account risk policies (`vto_account_risk_policies`, `GET/PATCH /risk/policy`, audit log, version) and re-evaluate all context dimensions from locked database state inside submit, pending-order submit and fill transactions. Covered by PostgreSQL integration tests for policy enforcement in submit, policy-blocked fills and restored limits.
- [x] Add deterministic race/failure-injection tests for submit-vs-kill-switch, fill-vs-kill-switch, fill/cancel, stop-vs-in-flight cycle, policy change vs fill and reconciliation fail-closed submission.
- [x] Persist risk breakers with operator reset, history and audit; feed active breakers into the locked risk context and the `PERSISTED_BREAKER_ACTIVE` reason. Test trip -> block -> reset -> allow.
- [x] Add membership re-check under the order lock (`MEMBERSHIP_REVOKED`) and tests for revoke-vs-submit races, concurrent sells and reserved resting-sell quantity.
- [x] Add a deterministic synthetic order book with partial fills, ladder walk and dust sweep, plus matcher and restart recovery tests.
- [x] Add agent decision traces (`vto_agent_decisions`) and a UI panel; add audit search with action/text/date filters.
- [x] Add evidence reachability verification, deploy schema/budget/smoke validation and mapped strategy parameters on the PAUSED agent.
- [x] Add structured request logs and `docs/OPERATIONS.md` with alert examples and a verified backup/restore drill.
- [x] Author Playwright E2E specs for login, session failure, role matrix and offline states; execution blocked in this VM by missing Chromium libraries.
- [x] Add the Risk & Safety page with the owner/admin policy editor, reconciliation report and emergency controls; the AI Trading Floor is the routed home page with an animated 3D office, agent-to-agent floor talk, camera presets and a 2D fallback.
- [ ] Remaining failure injection: membership revocation during active requests, concurrent sells/reservations, database failover and browser E2E across roles.

## Immediate next implementation batch

Next batch: persist breaker state across restarts, add browser E2E for the owner/admin/operator/researcher/viewer journeys, add membership-revocation and concurrent-sell failure tests, then finish agent decision traces and evidence verification. Keep changes feature-wise; do not merge or enable real-money execution as part of MVP completion.
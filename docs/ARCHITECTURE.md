# Architecture

## Context
Private operator web app. React 3D office/dashboard communicates with NestJS API. Backend owns agent registry, strategy execution, risk checks, order lifecycle, portfolio ledger, audit journal, and provider integration. Browser never holds broker credentials or decides if an order is safe.

## Components
- Web: routed React app. The AI Trading Floor is the home page: animated 3D office where agent avatars walk to colleagues, talk with speech bubbles driven by real market/account events, and show desk, wall-screen and activity detail; camera presets and a 2D fallback view. Separate pages for Dashboard, Market, Orders, Agents, Research, Backtests, Team and Risk & Safety share one account data provider.
- API: REST commands/queries, validation, auth boundary, WebSocket gateway, rate limiting.
- Agent runtime: scheduler/event-driven strategy runners; each agent has config/version, state, watchlist, timeframe, risk budget, decision trace.
- Strategy: consumes normalized market snapshot and portfolio; returns typed signal/proposal only, no broker or secret access.
- Risk service: centralized deterministic fail-closed checks; sole path to order creation. Limits come from an editable, persisted per-account policy (`vto_account_risk_policies`) with domain defaults. Order submit and fill transactions load the policy and rebuild the full risk context from locked database rows (account balance `FOR UPDATE`, positions, rolling order window, mark prices, market freshness, execution-error count, active persisted breakers).
- Breaker store: `vto_account_breakers` keeps active breaker state until an operator reset; `vto_breaker_events` keeps history and every trip/reset is audited. Active breakers map to `PERSISTED_BREAKER_ACTIVE` inside the locked transaction, so loosening the policy does not silently unblock the account.
- Order manager: idempotent commands, state transitions, paper/external adapter, reconciliation. The locked transaction re-checks account membership (`MEMBERSHIP_REVOKED`) and, for automation orders, the persisted run generation (`AUTOMATION_STOPPED`); stop bumps the generation so an in-flight cycle cannot commit after stop.
- Paper broker: fills with configurable fees/spread/slippage, partial fills, rejection and cancellation. Resting-order matching walks a deterministic five-level synthetic book (`packages/trading-domain/src/order-book.ts`) with per-cycle participation, partial fills and a dust sweep. Queue priority and latency are simplified.
- Agent decisions: `vto_agent_decisions` stores each buy/sell/skip trace with reason, risk outcome, order link, cycle id and config version; exposed read-only at `GET /agents/:id/decisions`.
- Market data: normalized tick/candle model, provider adapters, health and stale/out-of-order validation.
- Portfolio/ledger: cash, positions, realized/unrealized P&L, fees, equity snapshots.
- Audit/event journal: append-only decision, risk, order, fill, mode, config, breaker and kill-switch events, searchable by owner/admin through `GET /audit` (action, text, date range, pagination).
- Observability: structured JSON request logs with `X-Request-Id` (method, path without query, status, duration only), Prometheus metrics including `vto_risk_breaker_active`, readiness checks and the runbook in `docs/OPERATIONS.md`.
- PostgreSQL is source of truth; Redis is never authoritative for orders/balances/audit.
- Provider ports isolate vendor-specific types.

## Order flow
1. Validated market event arrives.
2. Versioned strategy evaluates it.
3. Strategy emits constrained proposal with instrument, side, quantity/notional, type, expiry, and evidence metadata.
4. Proposal schema validation and centralized risk engine. The service preflight approves or rejects, then the order transaction re-evaluates the full policy context from locked state; the transaction decision is authoritative.
5. Risk outcome/reason codes persisted on the order and every fill; rejection stops there.
6. Approved proposal routes to paper broker by default; external execution adapter absent/disabled until later.
7. Order transitions persist; pending-order fills re-check kill switch, policy, exposure, drawdown, active breakers and automation generation in the locked fill transaction before ledger updates.
8. Portfolio snapshots/events broadcast to UI.
9. External-provider reconciliation added when applicable.

## Domain modules
market-data, agents, strategies, signals, risk, orders, execution, portfolio, backtesting, audit, settings, realtime, auth/security. Start as modular monolith; extract services only when measured needs justify it.

## Workspace
```
apps/web/                 React + Vite + R3F office
apps/api/                 NestJS modular API, agent registry, paper order/portfolio endpoints
packages/contracts/       shared agent/order/risk/portfolio/event/status schemas
packages/trading-domain/  deterministic paper risk gate and trading constants
packages/config/           shared config when needed
docs/                     plans, architecture, safety, roadmap, ADRs
AGENTS.md CLAUDE.md
.github/copilot-instructions.md
```

## Real-time
Typed, versioned, timestamped WebSocket events with stable IDs. Backend is authoritative. Reconnect with backoff, detect gaps, refresh snapshots, show stale/disconnected status. Batch high-frequency updates and avoid rerendering whole scene per tick. Never expose secrets or unrestricted LLM reasoning to browser.

## Security and correctness
Validate all inputs/provider data. Use DB constraints, migrations, and transactions for order/ledger correctness. Encrypt provider secrets at rest later, key material outside DB/logs. Least privilege, secure headers, appropriate CSRF/CORS, request limits, redaction, audit retention. Idempotency keys and unique external order IDs prevent duplicates.

## Performance
Reuse/instance 3D geometry/materials, cap device pixel ratio, dynamic scene detail, lazy assets, 2D and reduced-motion alternatives. Debounce search, paginate history, cache non-authoritative reads, fix N+1, index queries. Bounded queues/backpressure and metrics for event lag, reconnects, retries, provider errors.
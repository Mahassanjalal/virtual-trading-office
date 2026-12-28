# Architecture

## Context
Private operator web app. React 3D office/dashboard communicates with NestJS API. Backend owns agent registry, strategy execution, risk checks, order lifecycle, portfolio ledger, audit journal, and provider integration. Browser never holds broker credentials or decides if an order is safe.

## Components
- Web: 3D scene, agent details, dashboard, timeline, controls, settings, accessible 2D table.
- API: REST commands/queries, validation, auth boundary, WebSocket gateway, rate limiting.
- Agent runtime: scheduler/event-driven strategy runners; each agent has config/version, state, watchlist, timeframe, risk budget, decision trace.
- Strategy: consumes normalized market snapshot and portfolio; returns typed signal/proposal only, no broker or secret access.
- Risk service: centralized deterministic fail-closed checks; sole path to order creation.
- Order manager: idempotent commands, state transitions, paper/external adapter, reconciliation.
- Paper broker: fills with configurable fees/spread/slippage, partial fills, rejection and cancellation.
- Market data: normalized tick/candle model, provider adapters, health and stale/out-of-order validation.
- Portfolio/ledger: cash, positions, realized/unrealized P&L, fees, equity snapshots.
- Audit/event journal: append-only decision, risk, order, fill, mode, config, and kill-switch events.
- PostgreSQL is source of truth; Redis is never authoritative for orders/balances/audit.
- Provider ports isolate vendor-specific types.

## Order flow
1. Validated market event arrives.
2. Versioned strategy evaluates it.
3. Strategy emits constrained proposal with instrument, side, quantity/notional, type, expiry, and evidence metadata.
4. Proposal schema validation and centralized risk engine.
5. Risk outcome/reason codes persisted; rejection stops there.
6. Approved proposal routes to paper broker by default; external execution adapter absent/disabled until later.
7. Order transitions persist; fills update ledger transactionally.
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
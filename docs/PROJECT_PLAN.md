# Virtual Trading Office — Product & Engineering Plan

## Vision
Build a private AI-assisted automated trading workstation that resembles the supplied screenshot: a 3D trading floor with desks, trader avatars, labels/status bubbles, event activity, shared profit/performance wall display, and individual trader profiles. Behind each avatar is a software agent with a strategy, state, portfolio, decision journal, and defined execution permissions.

The product supports market monitoring, strategy research, transparent signals, paper trading, and eventually optional real execution through selected providers. This is a software project, not a promise of returns or financial advice.

## Principles
1. Safety before autonomy: risk and execution permissions are deterministic, outside AI reasoning.
2. Explainability: every signal/order has timestamp, strategy version, inputs, reason codes, and lifecycle trace.
3. Simulation first: fees, spread, slippage, partial fills, rejections, and realistic order states.
4. Private single-operator MVP; design clean boundaries without premature SaaS/microservice complexity.
5. The office visualizes real backend agent state/events, not random decorative activity.
6. Market-agnostic domain core with provider adapters per asset class.
7. Honest accounting: realized/unrealized P&L, fees, equity, exposure, and drawdown are distinct.

## Screenshot-inspired experience
- Wide/isometric 3D office, modern glass partitions, desks, chairs, screens, plants, and central wall display.
- Clickable agent badges show name, instrument, strategy, mode, state, positions, daily P&L, and latest decision.
- Activity lines/indicators reflect actual events.
- Shared display shows equity, P&L, return, drawdown, and system health.
- Event feed summarizes market observation, signal, risk decision, order, fill/rejection, exit, pause, and errors.
- Camera orbit/zoom, focus trader, mute control, responsive layout, and accessible 2D table fallback.

## MVP
- pnpm monorepo, docs, CI, Docker Compose, environment validation.
- Polished interactive 3D office with 8–12 desks and synthetic events.
- Dashboard: equity, P&L, open positions, daily loss, bot health, mode.
- Bot registry and lifecycle controls; watchlists, timeframes, strategy params, paper capital.
- NestJS API, typed contracts, real-time events, persistence.
- Market-data abstraction with seeded/mock feed clearly marked simulated.
- Paper broker and order/position/account lifecycle; configurable fees and slippage.
- Deterministic starter strategies (trend/momentum/mean reversion) with no LLM execution dependency.
- Independent risk engine: order notional, symbol exposure, positions, daily loss, drawdown, allowlist, stale data, cooldown, global kill switch.
- Decision journal, order history, portfolio ledger, reproducible replay.
- Tests, setup guide, seed/demo data.

## Later milestones
- Historical candle ingestion and backtesting with out-of-sample/walk-forward evaluation, fees, slippage, benchmark, and overfit warnings.
- Real provider market data after owner chooses asset class/provider; contract tests and reconnect/replay.
- AI research/sentiment agent proposes evidence-linked analysis, never direct orders.
- Supervisor monitors agents and proposes capital changes; human approval for strategy/config updates.
- Secure broker/exchange integration in shadow mode first; later explicit live opt-in, allowlists, low limits, kill switch, monitoring.
- Multi-agent strategy comparison, alerts/reports, deployment, backups, and additional office layouts.

## User stories
- Owner sees running, paused, degraded, and stopped agents at a glance.
- Clicking an avatar reveals strategy, portfolio, decisions, risk budget, and order history.
- Agents can be started/stopped and configured without restarting the app.
- Paper orders pass risk checks, simulate fills, update ledger, and appear in office activity.
- One emergency control pauses all agents and prevents new orders.
- Strategy results are compared with realistic costs and caveats.
- Every rejected order has a reason; every accepted order is traceable.
- New providers can be integrated without changing strategy code or bypassing risk.

## Non-goals for MVP
Brokerage/custody, public client funds, profit guarantees, high-frequency trading, public SaaS billing, or unconstrained AI trading. Live execution is not part of initial prototype.

## Success criteria
- Local setup from documented commands.
- Interactive, responsive 3D office with performance and 2D fallback.
- UI shows API-fed states; demo values are unmistakably marked.
- Paper order flows proposal → risk → order → fill/reject → ledger.
- Loss limits and kill switch deterministically stop new orders.
- Same replay input yields same strategy output.
- Tests cover order lifecycle, risk boundaries, idempotency, and mode gating.
- Demo/paper require no credentials; live execution disabled by default.

## Stack
Strict TypeScript, pnpm; React + Vite + React Three Fiber + Three.js + Drei; NestJS modular monolith; PostgreSQL + Prisma; Redis cache/queues; REST + WebSocket; Vitest/Jest + Playwright; Docker Compose and GitHub Actions.

## Delivery
1. Plan, agent instructions, repo scaffold, visual scene.
2. Agent domain, seeded event stream, office-state mapping.
3. API, contracts, WebSocket, dashboard.
4. Paper order lifecycle, deterministic risk, persistence.
5. Backtesting and market data adapter.
6. Shadow provider integration; live execution only after explicit safety gate.
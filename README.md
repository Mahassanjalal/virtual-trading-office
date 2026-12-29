# Virtual Trading Office

A private, safety-first trading workstation prototype with a 3D virtual office, deterministic strategy agents, simulated paper execution, exchange OHLC charts and portfolio analytics.

> **Simulation only:** live trading and broker/exchange execution are not implemented. Public market data is not an execution connection, and simulated performance is not evidence of profitability or future performance.

## Screenshots

All images below come from the running app with the default paper account (live trading disabled), captured at 1440×900 during the browser check described in [Checks](#checks). Files are in [`docs/screenshots/`](docs/screenshots). Floor talk is simulated dialogue built from real market, strategy and account event data; it never creates orders.

### AI Trading Floor (home page)

![AI Trading Floor: 3D office with agent desks, walking agents, speech bubble and live wall display](docs/screenshots/02-floor-overview.jpg)

The routed home page. Agents sit at desks, type while the paper runner is on, walk to a colleague to talk, and react to fills, rejections, kill-switch and runner events. The wall display and side panel show live account state. Camera presets switch between overview, follow selected agent and top view.

| | |
|---|---|
| ![Floor talk thread with agent messages and walking pair](docs/screenshots/03-floor-talk.jpg) **Floor talk.** Two agents talk; the side panel lists the live dialogue. | ![Bots running with paper orders filled](docs/screenshots/04-floor-bots-running.jpg) **Bots running.** The paper runner submits and fills simulated orders; the floor reacts. |
| ![Kill switch active on the floor](docs/screenshots/05-floor-kill-switch.jpg) **Kill switch.** Open orders are cancelled and the floor shows the active state until resume. | ![Follow camera focused on the selected agent](docs/screenshots/06-floor-follow-agent.jpg) **Follow camera.** Zooms to the selected agent; agent details stay in the side panel. |
| ![2D fallback view with agent cards](docs/screenshots/07-floor-2d.jpg) **2D view.** Accessible fallback and the default for reduced-motion users. | ![Sign-in page](docs/screenshots/01-login.jpg) **Sign in.** Account-scoped session; paper mode and live-disabled notice are always visible. |

### Pages

| | |
|---|---|
| ![Dashboard metrics, risk and reconciliation](docs/screenshots/08-dashboard.jpg) **Dashboard.** Equity, cash, exposure, risk status, runner state and reconciliation. | ![Market candlestick chart and quotes](docs/screenshots/09-market.jpg) **Market.** Exchange OHLC chart and live paper feed quotes. |
| ![Orders blotter](docs/screenshots/10-orders.jpg) **Orders.** Paper order blotter with status and risk decision. | ![Agents page](docs/screenshots/11-agents.jpg) **Agents.** Agent list, status control, strategy configuration and revision history. |
| ![Research proposals](docs/screenshots/12-research.jpg) **Research.** AI or human proposals; independent approval required before deployment. | ![Backtests page](docs/screenshots/13-backtests.jpg) **Backtests.** Deterministic candle replay with fees, slippage and drawdown caveats. |
| ![Team management](docs/screenshots/14-team.jpg) **Team.** Account members, roles and paper account provisioning. | ![Risk and safety page](docs/screenshots/15-risk-safety.jpg) **Risk & Safety.** Editable per-account policy, emergency controls and ledger reconciliation. |

### Safety and ops hardening

| | |
|---|---|
| ![Persisted risk breakers and audit journal](docs/screenshots/16-risk-breakers-audit.jpg) **Breakers and audit.** Persisted breakers with operator reset, breaker history and searchable audit journal. | ![Agent decision trace](docs/screenshots/17-agent-decision-trace.jpg) **Decision trace.** Each buy, sell and skipped signal records its reason, risk outcome, order link and config version. |
| ![Research evidence verification](docs/screenshots/18-research-evidence.jpg) **Evidence checks.** Research evidence links are fetched without redirects and labelled VERIFIED, UNREACHABLE or INVALID; deploy validation is shown after deployment. | |

## Implemented
- React/Vite/Three.js virtual office with agent desks, portfolio view, event journal and operator kill switch.
- Routed multi-page web UI with the animated AI Trading Floor as the home page (walking/talking agents with speech bubbles, live floor-talk thread, event reactions, camera presets, 2D fallback) plus Dashboard, Market, Orders, Agents, Research, Backtests, Team and Risk & Safety pages backed by one account data provider.
- Editable, versioned and audited per-account paper risk policy (`GET/PATCH /risk/policy`) with a Risk & Safety editor. Order submit and pending-order fill transactions re-evaluate the full extended risk context from locked PostgreSQL state (balance lock, positions, policy, rolling order window, mark prices).
- NestJS API and shared TypeScript contracts.
- Public Binance BTC/USD, ETH/USD and SOL/USD quote polling with provider health and stale-feed detection.
- Binance historical OHLC ingestion for 1m, 5m, 15m, 1h, 4h and 1d candles.
- Exchange OHLC candlestick chart and Socket.IO live tick updates with automatic browser reconnection and REST fallback.
- Deterministic EMA, momentum, RSI/mean-reversion, breakout and volatility strategies with validated per-agent parameters, audited immutable config revisions, agent creation/config editor/history UI and shared automation/backtest evaluator; paper runner requires explicit operator start.
- Long-only paper orders with allowlists, notional/order/loss checks, idempotency, fees, fixed spread and slippage.
- PostgreSQL transactions for paper orders, fills, cash balances, ledger entries and positions, with account-row locking and account-scoped idempotency.
- Account-keyed portfolio, position, fee, P&L, order-count, event and kill-switch state; account snapshots refresh from PostgreSQL before risk decisions and automation cycles.
- Owner-only paper-account provisioning, membership-based login/account selection, member assignment/revocation and route-level RBAC.
- Account-scoped order caches, backtest histories, per-account automation leases and independent normalized-ledger reconciliation (`GET /orders/reconciliation`). Readiness fails on drift and new paper orders fail closed when an account does not reconcile.
- Extended deterministic pre-trade risk context populated from the refreshed account snapshot, market freshness, rolling order-rate window and execution-error counter: symbol/portfolio/agent exposure caps, drawdown cap, stale-data check and order-rate/error breakers.
- GTC limit paper orders with pending/partial/filled/cancelled/rejected states, transactional fill/ledger/position updates and deterministic partial-liquidity matching.
- Scheduled candle ingestion, bounded gap repair, secondary public Binance endpoint fallback and PostgreSQL LISTEN/NOTIFY market WebSocket fan-out.
- Walk-forward out-of-sample evaluation with sequential folds, compounded returns and buy-and-hold benchmark comparison.
- Append-only audit events for authentication, membership changes, research proposals and governance actions.
- Human-governed strategy proposals with independent approval/rejection and paper deployment that creates a PAUSED agent.
- AI-assisted strategy proposal generation through an allowlisted OpenAI-compatible provider, strict output validation, token/cost metadata, failure audit, account-level daily/concurrency budgets and mandatory independent human approval.
- Prometheus-format operational metrics and readiness checks.
- Persisted account risk breakers (`vto_account_breakers`, `vto_breaker_events`) with active state across restarts, operator reset endpoint and UI, breaker history and `vto_risk_breaker_active` gauge. Active breakers block new orders and fills until deliberately reset.
- Automation run generations: start/stop bump a persisted generation; an in-flight cycle whose generation is stale cannot commit an order or fill after stop (`AUTOMATION_STOPPED`). Restart never auto-starts a runner.
- Membership re-check inside the locked order transaction (`MEMBERSHIP_REVOKED`), plus concurrency tests for revocation races and competing sells/reserved position quantity.
- Simulated five-level paper order book with per-cycle participation, ladder walking, partial fills and a dust sweep; restart recovery keeps pending orders, kill switch and breakers.
- Agent decision traces (`vto_agent_decisions`, `GET /agents/:id/decisions`) for every buy, sell and skipped signal, with reason, risk decision, order link and config version.
- New deterministic `Regime trend` strategy (EMA gap plus ATR volatility ceiling) with validated parameters, defaults in the agent and backtest forms and a research-provider entry.
- Research evidence verification without redirects (HTTPS only, private hosts blocked) and pre-deploy validation of strategy schema, risk budget ($1–$1,000) and a deterministic smoke backtest; the PAUSED agent stores mapped parameters and a config-version row.
- Audit search (`GET /audit`) with action, text, date range and pagination, read-only for owner/admin.
- Structured JSON request logs with `X-Request-Id` correlation (no query strings, headers or bodies), plus `docs/OPERATIONS.md` with alert examples and a runnable logical backup/restore drill.
- Playwright E2E suite (`e2e/`) for login, session failure, role matrix and offline/degraded states. All 8 specs pass against the local paper app (PostgreSQL on 5432, API on 3001, Vite on 3000). On a VM without Chromium system libraries, `scripts/run-e2e.sh` extracts local library copies and runs the suite without root.

## Important limitations
- Paper-only. No broker adapter, broker credentials, broker order route or real-money execution. `LIVE_TRADING_ENABLED=false` remains mandatory.
- GTC orders use a deterministic synthetic order book (five levels, fixed notional depth, up to 25% of the remaining order per cycle, dust sweep), not exchange depth, queue priority, latency or real market impact.
- Market WebSocket events contain public market data only. Private account-event WebSocket delivery is not implemented.
- Structured request logs and request ids are implemented; distributed tracing, alert routing, SLO dashboards and automated backup scheduling remain outstanding.
- AI research generation creates a proposal only. It does not approve, deploy, activate agents or submit orders. Evidence URLs are checked for reachability, not truth or quality. Model evaluation and prompt red-team pipelines remain outstanding.
- Provider token cost is only estimated when both input and output per-million token rates are configured.
- Deep historical pagination/backfill and comprehensive provider failover testing remain outstanding.

## Local development
Prerequisites: Node.js 22 LTS and pnpm 9.

```bash
cp .env.example .env
pnpm install
docker compose up -d postgres redis
pnpm dev:api
pnpm dev
```

API: http://localhost:3000/api/v1 · Web: http://localhost:5173

The web dev server allows localhost and direct IPs only. To expose a preview under another hostname, start Vite with `VTO_ALLOWED_HOSTS=<exact-preview-hostname>` (comma-separated for more than one) and point the proxy at the API with `VTO_API_TARGET=http://127.0.0.1:3001`. No tracked config allows all hosts.

## Checks
```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build

# Browser E2E (start PostgreSQL, the API and the web server first)
pnpm exec playwright install chromium
E2E_BASE_URL=http://127.0.0.1:3000 pnpm test:e2e

# VM without Chromium system libraries (no root needed)
E2E_BASE_URL=http://127.0.0.1:3000 scripts/run-e2e.sh
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Trading safety policy](docs/TRADING_SAFETY.md)
- [Roadmap and status](docs/ROADMAP.md)
- [API reference](apps/api/README.md)
- [Coding agent instructions](AGENTS.md)

- [Operations runbook](docs/OPERATIONS.md)

CI is removed at the owner's request. Run the checks locally. Integration tests need `DATABASE_URL`; they skip without it.

# Virtual Trading Office API

NestJS API. All order execution is paper-only. Binance public ticker data is polled every five seconds by default. Historical Binance OHLC is ingested on demand and on a PostgreSQL-backed schedule into normalized candle rows.

## Run locally
```bash
cp .env.example .env
pnpm install
docker compose up -d postgres redis
pnpm dev:api
pnpm dev
```
API: http://localhost:3000/api/v1 · Web: http://localhost:5173

## Persistence and accounts
- Set `DATABASE_URL` to enable PostgreSQL and automatic ordered migrations in `apps/api/migrations`.
- Migrations create normalized trading/account tables, the seeded `default-paper` account, legacy snapshot backfill, account membership/session state, global login identity uniqueness and AI research usage audit storage.
- Paper order/fill/ledger/position/cash writes are transactional. Account balance rows are locked during writes; database uniqueness enforces account-scoped idempotency.
- Portfolio and position state is keyed by account and refreshed from a repeatable-read PostgreSQL snapshot before risk decisions, portfolio responses and automation cycles.
- Account memberships are checked on every authenticated request. Removing a membership invalidates that account's existing bearer session on its next request.
- Bootstrap the first OWNER using `VTO_BOOTSTRAP_ADMIN_EMAIL` and `VTO_BOOTSTRAP_ADMIN_PASSWORD`; use a unique password of at least 14 characters.
- OWNER can create another paper account. The creator is automatically an OWNER member of that account. Login accepts an optional `accountId`; omit it to use `default-paper`.
- OWNER/ADMIN can add an existing login identity to the active account with `POST /auth/members`; membership roles are account-scoped. OWNER/ADMIN can revoke a non-owner membership with `DELETE /auth/members/:userId`.
- When PostgreSQL is unavailable, a limited in-memory/snapshot development fallback is used. Authenticated account provisioning and research governance require PostgreSQL.

## API endpoints

### Authentication and account membership
- `POST /auth/login` — `{email,password,accountId?}`; returns an opaque bearer token bound to the selected account.
- `POST /auth/logout` — revoke the current bearer session.
- `POST /auth/accounts` — OWNER only; creates a new paper account with its own initial USD balance.
- `POST /auth/members` — OWNER/ADMIN; body `{email,role}`; adds an existing user to the active account. OWNER membership cannot be delegated or demoted; ADMIN cannot assign/remove another ADMIN.
- `DELETE /auth/members/:userId` — OWNER/ADMIN; revoke a non-owner account membership.
- `POST /auth/users` — OWNER/ADMIN; create a new global login identity in the active account.

### Trading, market data and operations
- `GET /health` — public mode and liveness; `GET /health/ready` — authenticated dependency readiness; `GET /health/metrics` — OWNER/ADMIN Prometheus metrics.
- `GET /agents`, `GET /agents/:id`, `GET /agents/:id/performance`, `POST /agents`, `PATCH /agents/:id/status`, `PATCH /agents/:id/config`, `GET /agents/:id/config/history` — account-scoped agent operations. Config patch accepts optional `strategyParameters` and `riskBudgetUsd`; each valid update increments config version, inserts an immutable history row and audit event atomically. Config patch accepts optional `strategyParameters` and `riskBudgetUsd`; each valid update increments config version, inserts an immutable history row and audit event atomically.\n- `POST /agents` accepts optional strategy-specific `strategyParameters`; configs are validated by the same deterministic evaluator used by automation and backtests, persisted as JSONB with `strategyConfigVersion=1`, and new agents start PAUSED. `GET /agents/:id` and list responses expose the active parameters/version; historical revisions are stored in `vto_agent_strategy_versions`. Example: `{ name: 'Breakout test', symbol: 'BTC/USD', strategy: 'Breakout', strategyParameters: { breakoutLookback: 12 }, riskBudgetUsd: 250 }`. Supported bounded parameters: trend (`fastEmaPeriod`, `slowEmaPeriod`); breakout (`breakoutLookback`); RSI/mean-reversion (`rsiPeriod`, `rsiOversold`, `rsiOverbought`); momentum/scalper/volatility (`momentumLookback`, `momentumThresholdPct`). Unsupported strategy/parameter combinations fail validation.
- `GET /portfolio` — active account paper cash, equity, positions, P&L and fees.
- `GET /orders`, `POST /orders` — risk-checked account-scoped paper orders. Use `orderType=LIMIT,timeInForce=GTC` for a resting paper order.
- `POST /orders/:id/fills` — operator-supplied simulated partial/full fill; limit-price and account checks apply.
- `POST /orders/:id/cancel` — cancel an open resting paper order.
- `GET /events` — recent active-account event journal.
- `GET /market` — public quote snapshot with provider source and health.
- `GET /market/:symbol/history?limit=100` — recent sampled price history.
- `GET /market/candles/provider?symbol=BTC/USD&timeframe=1h&limit=500` — fetch and persist public Binance OHLC candles. Symbols: BTC/USD, ETH/USD, SOL/USD. Timeframes: 1m, 5m, 15m, 1h, 4h, 1d. Limit is capped at 1,000.
- `GET /market/candles?symbol=BTC/USD&timeframe=1h` — retrieve the latest stored candle batch.
- `POST /market/candles` — validate/import caller-supplied OHLC candles.
- `GET /automation/status`, `POST /automation/start`, `POST /automation/stop` — account-scoped paper runner controls. Automation is operator-started and stops on process restart.
- `GET /risk/status`, `POST /risk/kill-switch`, `POST /risk/resume` — authenticated active-account kill-switch state and paper order breaker.
- `POST /backtests`, `GET /backtests` — historical candle simulation and active-account run history.
- `POST /backtests/walk-forward` — chronological out-of-sample folds and buy-and-hold benchmark comparison.
- `GET /research/proposals`, `POST /research/proposals` — list/create human-authored proposals.
- `POST /research/proposals/generate` — generate a draft proposal with an allowlisted AI provider. Requires OWNER/ADMIN/RESEARCHER.
- `POST /research/proposals/:id/approve`, `POST /research/proposals/:id/reject` — independent human review; creators cannot review their own proposal.
- `POST /research/proposals/:id/deploy-paper` — creates a PAUSED paper agent after approval; activation and automation start remain separate operator actions.

## AI research provider configuration
AI generation is optional. It is disabled unless a provider key is configured.

- `VTO_RESEARCH_API_KEY` or `OPENAI_API_KEY` — provider credential.
- `VTO_RESEARCH_BASE_URL` — defaults to `https://api.openai.com/v1`.
- `VTO_RESEARCH_ALLOWED_HOSTS` — comma-separated exact HTTPS host allowlist; defaults to `api.openai.com`.
- `VTO_RESEARCH_MODEL` — defaults to `gpt-4.1-mini`.
- `VTO_RESEARCH_ALLOWED_MODELS` — comma-separated model allowlist; defaults to `gpt-4.1-mini`.
- `VTO_RESEARCH_INPUT_USD_PER_1M` and `VTO_RESEARCH_OUTPUT_USD_PER_1M` — configure both to record estimated USD cost. If either is absent or usage is omitted by the provider, cost remains unknown (`null`).
- `VTO_RESEARCH_MAX_RUNS_PER_ACCOUNT_PER_DAY` and `VTO_RESEARCH_MAX_CONCURRENT_RUNS_PER_ACCOUNT` — configurable account-scoped generation quotas (defaults: 20 per day and 2 in flight). Reservation is serialized with a PostgreSQL advisory transaction lock.

The provider call has a 30-second timeout, rejects redirects, caps response size and output tokens, and exposes no tools or broker credentials. Model output is schema-validated and limited to the paper engine's built-in strategies (Trend following, Momentum, Mean reversion, Breakout, Volatility filter, Paper scalper, RSI signals, Trend confirmation); evidence references must point to the request's supplied URL indices. AI proposal parameters and risk fields remain research metadata and are not automatically applied to deployed agents; separately, manually created paper agents can now use validated strategy parameters through the agent API. Deployment atomically creates a PAUSED agent and marks the proposal DEPLOYED. Raw research briefs are not persisted. Usage, provider/model, prompt version, estimated cost and success/failure codes are stored in `vto_ai_research_runs`. AI-generated proposals always start as `PROPOSED`; no generation path can approve, deploy, activate or submit an order. Evidence URLs are references supplied by the user and are not independently verified.

## WebSocket market feed
- Socket.IO namespace: `/market` on the API origin.
- Event: `market:update`, containing the latest public market snapshot and normalized sampled ticks.
- Event: `market:status`, containing stale/error status when the provider request fails.
- Browser client uses WebSocket with polling fallback, automatic reconnection/backoff and REST candle refresh as fallback.
- Feed is public market data only; no private account event is broadcast.

## Safety and limitations
- Paper order execution only. No broker adapter, broker credentials, live order route or live execution flag is enabled; `LIVE_TRADING_ENABLED=false` is mandatory.
- GTC orders use a deterministic partial-liquidity approximation (up to 25% of remaining quantity per automation cycle), not an exchange order book.
- Scheduled OHLC ingestion and bounded gap repair run when PostgreSQL is configured; deep historical pagination/backfill and comprehensive provider failover tests remain outstanding.
- Basic Prometheus metrics are exposed at `/health/metrics`; distributed tracing, structured logs, alert routing and SLO dashboards are not configured.

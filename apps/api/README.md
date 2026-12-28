# Virtual Trading Office API

NestJS API. All order execution is paper-only. Binance public ticker data is polled every five seconds by default. Historical Binance OHLC is ingested on demand and on a PostgreSQL-backed schedule into normalized candle rows.

## Run locally
```bash
pnpm install
docker compose up -d postgres redis
pnpm dev:api
pnpm dev
```
API: http://localhost:3000/api/v1 · Web: http://localhost:5173

## Persistence
- Set `DATABASE_URL` to enable PostgreSQL and automatic ordered migrations in `apps/api/migrations`.
- Migrations 0001–0009 create the snapshot store, normalized trading tables, default `default-paper` account and balance, legacy JSONB backfill, durable account-level kill-switch state, normalized market candles, provider health and append-only audit logs.
- When PostgreSQL is enabled, `POST /orders` writes the order, fill record, ledger entries, cash balance and position in one database transaction. The account balance row is locked during the transaction; the account/idempotency unique constraint prevents duplicate order effects.
- Portfolio balances and positions hydrate from normalized PostgreSQL rows at startup. The in-memory dashboard state is updated only after a database commit succeeds.
- When PostgreSQL is configured, historical candles use `vto_market_candles`; scheduled ingestion runs for supported intervals unless `MARKET_HISTORY_INGESTION_ENABLED=false`. Without PostgreSQL, candle history uses the in-memory/snapshot development fallback.
- Current normalized trading persistence is single-account (`default-paper`). Agent registry and event journal still use snapshot persistence; the global kill switch is also enforced from the normalized account row. Authentication uses PostgreSQL-backed bearer sessions. Bootstrap the first OWNER using `VTO_BOOTSTRAP_ADMIN_EMAIL` and `VTO_BOOTSTRAP_ADMIN_PASSWORD`; the password must be at least 14 characters. OWNER/ADMIN can provision users with `POST /auth/users`. The current workspace is still single-account (`default-paper`); multi-account isolation is not implemented.

## API endpoints
- `POST /auth/login`, `POST /auth/logout`, `POST /auth/users` — bearer sessions, revocation and owner/admin user provisioning.
- `GET /health` — mode, kill switch, uptime and storage status; `GET /health/ready` — authenticated dependency readiness; `GET /health/metrics` — OWNER/ADMIN Prometheus metrics.
- `GET /agents`, `GET /agents/:id`, `GET /agents/:id/performance`, `POST /agents`, `PATCH /agents/:id/status`.
- `GET /portfolio` — paper cash, equity, positions, P&L and fees.
- `GET /orders`, `POST /orders` — risk-checked paper orders. Use `orderType=LIMIT,timeInForce=GTC` for a resting paper order.
- `POST /orders/:id/fills` — operator-supplied simulated partial/full fill; limit-price and account checks apply.
- `POST /orders/:id/cancel` — cancel an open resting paper order.
- `GET /events` — recent office event journal.
- `GET /market` — quote snapshot with provider source and health.
- `GET /market/:symbol/history?limit=100` — recent sampled price history.
- `GET /market/candles/provider?symbol=BTC/USD&timeframe=1h&limit=500` — fetch and persist public Binance OHLC candles. Symbols: BTC/USD, ETH/USD, SOL/USD. Timeframes: 1m, 5m, 15m, 1h, 4h, 1d. Limit is capped at 1,000.
- `GET /market/candles?symbol=BTC/USD&timeframe=1h` — retrieve the latest stored candle batch.
- `POST /market/candles` — validate/import caller-supplied OHLC candles.
- `GET /automation/status`, `POST /automation/start`, `POST /automation/stop` — paper runner controls.
- `POST /risk/kill-switch`, `POST /risk/resume` — global paper order breaker.
- `POST /backtests`, `GET /backtests` — historical candle simulation and local run history.
- `POST /backtests/walk-forward` — chronological out-of-sample folds and buy-and-hold benchmark comparison; pass `options.trainingCandles`, `testingCandles` and `stepCandles` to configure the evaluation.
- `/research/proposals` — submit/list strategy proposals. OWNER/ADMIN independently approve/reject; paper deployment creates a PAUSED agent that still requires explicit operator activation.

## WebSocket market feed
- Socket.IO namespace: `/market` on the API origin.
- Event: `market:update`, containing the latest market snapshot and normalized sampled ticks.
- Event: `market:status`, containing stale/error status when the provider request fails.
- Browser client uses WebSocket with polling fallback, automatic reconnection/backoff, and REST candle refresh as a fallback.
- Feed is public market data only; it cannot submit orders.

## Safety and limitations
- Paper order execution only. No broker adapter, broker credentials, live order route or live execution flag is enabled.
- Market/IOC orders remain immediate simulated fills. GTC limit orders can remain pending and receive partial fills; the automatic paper matcher uses a deterministic 25%-of-remaining liquidity approximation, not an order book.
- Scheduled OHLC ingestion is enabled with PostgreSQL; paginated deep backfill, gap repair and provider failover are not implemented.
- Market WebSocket updates use PostgreSQL LISTEN/NOTIFY for multi-instance fan-out. Basic Prometheus metrics are exposed at `/health/metrics`; distributed tracing and alert delivery are not configured.
- API endpoints require bearer authentication except `GET /health` and `POST /auth/login`. RBAC applies to order, automation, agent, research and operational mutation routes. The app still supports only the seeded `default-paper` account.
- Strategy proposals are manually submitted; the app does not yet run autonomous LLM research agents. Approved paper deployment creates a PAUSED agent and does not automatically start it.

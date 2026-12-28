# Virtual Trading Office API

NestJS API. All order execution is paper-only. Binance public ticker data is polled every five seconds by default. Historical Binance OHLC is fetched on demand and stored in the persistence layer.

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
- Migrations 0001–0006 create the snapshot store, normalized trading tables, default `default-paper` account and balance, legacy JSONB backfill, and durable account-level kill-switch state.
- When PostgreSQL is enabled, `POST /orders` writes the order, fill record, ledger entries, cash balance and position in one database transaction. The account balance row is locked during the transaction; the account/idempotency unique constraint prevents duplicate order effects.
- Portfolio balances and positions hydrate from normalized PostgreSQL rows at startup. The in-memory dashboard state is updated only after a database commit succeeds.
- Without PostgreSQL, the application uses an in-memory development fallback.
- Current normalized trading persistence is single-account (`default-paper`). Agent registry and event journal still use snapshot persistence; the global kill switch is also enforced from the normalized account row. Authentication and multi-account ownership are not implemented.

## API endpoints
- `GET /health` — mode, kill switch, uptime and storage status.
- `GET /agents`, `GET /agents/:id`, `GET /agents/:id/performance`, `POST /agents`, `PATCH /agents/:id/status`.
- `GET /portfolio` — paper cash, equity, positions, P&L and fees.
- `GET /orders`, `POST /orders` — risk-checked paper orders.
- `GET /events` — recent office event journal.
- `GET /market` — quote snapshot with provider source and health.
- `GET /market/:symbol/history?limit=100` — recent sampled price history.
- `GET /market/candles/provider?symbol=BTC/USD&timeframe=1h&limit=500` — fetch and persist public Binance OHLC candles. Symbols: BTC/USD, ETH/USD, SOL/USD. Timeframes: 1m, 5m, 15m, 1h, 4h, 1d. Limit is capped at 1,000.
- `GET /market/candles?symbol=BTC/USD&timeframe=1h` — retrieve the latest stored candle batch.
- `POST /market/candles` — validate/import caller-supplied OHLC candles.
- `GET /automation/status`, `POST /automation/start`, `POST /automation/stop` — paper runner controls.
- `POST /risk/kill-switch`, `POST /risk/resume` — global paper order breaker.
- `POST /backtests`, `GET /backtests` — historical candle simulation and local run history.

## WebSocket market feed
- Socket.IO namespace: `/market` on the API origin.
- Event: `market:update`, containing the latest market snapshot and normalized sampled ticks.
- Event: `market:status`, containing stale/error status when the provider request fails.
- Browser client uses WebSocket with polling fallback, automatic reconnection/backoff, and REST candle refresh as a fallback.
- Feed is public market data only; it cannot submit orders.

## Safety and limitations
- Paper order execution only. No broker adapter, broker credentials, live order route or live execution flag is enabled.
- Current paper fills are immediate all-or-nothing simulations; partial fills, pending order management, book depth and queue position are not implemented.
- Historical candle ingestion runs on request; scheduled backfill, gap repair and failover are not implemented.
- Socket.IO is single-process. Multi-instance pub/sub and operational monitoring remain outstanding.
- Authentication, account ownership and RBAC are not implemented. Keep the API local/private and never expose it publicly or connect real accounts.
- Walk-forward backtesting, benchmark comparisons, AI research proposals and broker sandbox integration remain future milestones.

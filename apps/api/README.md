# Virtual Trading Office API

NestJS API. All order execution is paper-only. Binance public ticker data is polled every five seconds by default. Historical Binance OHLC is fetched on demand and stored in the existing persistence layer. Optional PostgreSQL currently persists JSONB snapshots for single-instance development; normalized tables are not yet used by trading services.

## Run locally
```bash
pnpm install
docker compose up -d postgres redis
pnpm dev:api
pnpm dev
```
API: http://localhost:3000/api/v1 · Web: http://localhost:5173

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
- Historical candle ingestion currently runs when the endpoint is requested; scheduled backfill, gap repair and failover are not implemented.
- Socket.IO is currently single-process. Multi-instance pub/sub and operational monitoring remain outstanding.
- Paper fills remain immediate and simplified; partial fills and order-book simulation are not yet implemented.
- PostgreSQL JSONB snapshot persistence remains single-instance only. Normalized migrations are not wired into service repositories, and atomic transaction-backed order/ledger/position writes remain outstanding.
- Authentication, account ownership and RBAC are not implemented. Keep the API local/private and never expose it publicly or connect real accounts.
- Walk-forward backtesting, benchmark comparisons, AI research proposals and broker sandbox integration remain future milestones.

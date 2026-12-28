# Virtual Trading Office

A private, safety-first trading workstation prototype with a 3D virtual office, deterministic strategy agents, simulated paper execution, exchange OHLC charts and portfolio analytics.

> **Simulation only:** live trading and broker/exchange execution are not implemented. Public market data is not an execution connection, and simulated performance is not evidence of profitability or future performance.

## Implemented
- React/Vite/Three.js virtual office with selectable agent desks, portfolio view, event journal and operator kill switch.
- NestJS API and shared TypeScript contracts.
- Public Binance BTC/USD, ETH/USD and SOL/USD quote polling with provider health and stale-feed detection.
- Binance historical OHLC ingestion endpoint for 1m, 5m, 15m, 1h, 4h and 1d candles, validation and persisted candle batches.
- Real OHLC candlestick chart with symbol/timeframe selectors; sampled REST refresh plus live price updates over Socket.IO/WebSocket.
- Socket.IO market namespace with reconnect/backoff in the browser; REST remains the historical data and fallback path.
- Deterministic EMA, momentum, RSI/mean-reversion, breakout and volatility strategies; operator must explicitly start the paper runner.
- Long-only paper orders with allowlists, notional/order/loss checks, idempotency, fees, fixed spread and slippage.
- Per-agent activity analytics and historical candle backtesting.

## Important limitations
- Historical candles are fetched from Binance on demand through the API; scheduled backfill, gap repair, provider failover and durable normalized candle storage remain outstanding.
- Socket.IO broadcasts current market ticks; the browser reconnects automatically and uses REST refresh as fallback. Multi-instance pub/sub fan-out and operational telemetry are not implemented.
- Paper execution is still a simplified immediate fill model. Partial fills, order-book depth, size impact, queue priority, latency and funding are not yet modeled.
- PostgreSQL still uses JSONB snapshots for live services. Normalized schema files are groundwork only; repository-backed atomic order/ledger/position transactions and multi-instance concurrency are not implemented.
- Authentication, account isolation and RBAC are not implemented. Keep the API local/private.
- Walk-forward evaluation, benchmark comparisons, AI research proposals, broker sandbox integration and live execution gates remain outstanding.
- No AI/LLM agent can execute orders, no broker adapter exists, and live trading remains disabled.

## Local development
Prerequisites: Node.js 22 LTS and pnpm 9.

```bash
pnpm install
docker compose up -d postgres redis
pnpm dev:api
pnpm dev
```

API: http://localhost:3000/api/v1 · Web: http://localhost:5173

## Checks
```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Trading safety policy](docs/TRADING_SAFETY.md)
- [Roadmap and status](docs/ROADMAP.md)
- [API reference](apps/api/README.md)
- [Coding agent instructions](AGENTS.md)

GitHub Actions CI is temporarily disabled at the repository owner's request. Do not restore it until explicitly asked.

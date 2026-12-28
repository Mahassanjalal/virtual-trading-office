# Virtual Trading Office

A private, safety-first trading workstation prototype with a 3D virtual office, deterministic strategy agents, simulated paper execution, exchange OHLC charts and portfolio analytics.

> **Simulation only:** live trading and broker/exchange execution are not implemented. Public market data is not an execution connection, and simulated performance is not evidence of profitability or future performance.

## Implemented
- React/Vite/Three.js virtual office with agent desks, portfolio view, event journal and operator kill switch.
- NestJS API and shared TypeScript contracts.
- Public Binance BTC/USD, ETH/USD and SOL/USD quote polling with provider health and stale-feed detection.
- Binance historical OHLC ingestion for 1m, 5m, 15m, 1h, 4h and 1d candles.
- Exchange OHLC candlestick chart and Socket.IO live tick updates with automatic browser reconnection and REST fallback.
- Deterministic EMA, momentum, RSI/mean-reversion, breakout and volatility strategies; paper runner requires explicit operator start.
- Long-only paper orders with allowlists, notional/order/loss checks, idempotency, fees, fixed spread and slippage.
- When PostgreSQL is configured, normalized transactional writes for paper orders, fills, cash balances, ledger entries, positions and historical OHLC candles. Account balance row locking serializes account writes; database uniqueness enforces account-scoped idempotency.
- Scheduled Binance OHLC ingestion for supported candle intervals, normalized provider-health state, and an on-demand backfill endpoint.
- Walk-forward out-of-sample evaluation with sequential folds, compounded returns and buy-and-hold benchmark comparison.
- Broker-independent `INTERNAL_SIMULATOR` paper execution adapter with adverse spread/slippage and explicit fail-closed behavior if `LIVE_TRADING_ENABLED=true`.
- Ordered SQL migrations with legacy JSONB paper-account balance/position/order backfill.
- Without PostgreSQL, the app uses an in-memory development fallback. With PostgreSQL, agent registry and event journal still use JSONB snapshots; the global kill switch is also stored in the normalized paper-account row.

## Important limitations
- PostgreSQL trading writes currently target one seeded account, `default-paper`. Authentication, multi-user account isolation and RBAC are not implemented; do not expose the API publicly.
- Agent registry and event journal still use snapshot persistence. The global kill switch is stored in the normalized account row and mirrored in the snapshot. The normalized trading repository is not yet a complete replacement for all application persistence.
- Partial fills and pending/partial/cancelled order transitions are not implemented. Current paper orders are immediate all-or-nothing simulated fills.
- Scheduled OHLC ingestion is enabled when PostgreSQL is configured; gap repair, historical pagination/backfill and provider failover remain outstanding.
- Socket.IO is single-process; multi-instance pub/sub, operational metrics, tracing and alerting remain outstanding.
- Authentication/RBAC, partial fills, AI research proposal governance, multi-instance WebSocket fan-out, operational monitoring and overfit diagnostics remain outstanding.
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

GitHub Actions CI is enabled for pull requests and pushes to `main` and the feature branch. It runs build, typecheck, lint and tests against PostgreSQL 16. The repository currently has no pnpm lockfile, so CI installs from the workspace manifests without frozen-lockfile enforcement.

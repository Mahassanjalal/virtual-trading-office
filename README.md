# Virtual Trading Office

A private, safety-first trading workstation prototype with a 3D virtual office, deterministic strategy agents, simulated paper execution, historical candle replay and portfolio analytics.

> **Simulation only:** live trading and broker/exchange execution are not implemented. Synthetic market prices and backtest results are not evidence of profitability or future performance.

## Implemented
- React/Vite/Three.js virtual office with selectable agent desks, portfolio view, event journal and operator kill switch.
- NestJS API and shared TypeScript contracts.
- Public Binance BTC/USD, ETH/USD and SOL/USD quote polling (5-second cadence) with explicit provider/source status, stale-feed detection and a synthetic opt-in fallback.
- Live market price-history chart in the web dashboard; public market data is separate from paper-only execution.
- Deterministic EMA, momentum, RSI/mean-reversion, breakout and volatility strategies; operator must explicitly start the paper runner.
- Long-only paper orders with allowlists, notional/order/loss checks, idempotency, fees, fixed 4 bps spread and 2 bps adverse slippage.
- Per-agent activity analytics for order counts, fill/reject rates, traded notional, fees, open exposure and unrealized P&L.
- Optional PostgreSQL JSONB snapshot persistence for agents, orders, portfolio state, events, synthetic prices, imported candles and saved backtests. This remains single-instance snapshot storage.
- Manual historical OHLC candle import API with validation, deduplication and bounded retention.
- Historical backtest engine/API/UI with next-candle-open fills, fees, fixed slippage, position sizing, drawdown, win rate, profit factor and exposure. Latest 50 run results are saved in the snapshot store.

## Important limitations
- Public quote data is sourced from Binance's unauthenticated REST ticker endpoint by default. The current chart plots recent sampled ticks, not exchange-native candlesticks; historical OHLC provider ingestion remains outstanding.
- Paper execution is a simplified immediate fill model. It does not model order-book depth, size impact, partial fills, queue priority, latency or funding.
- Normalized PostgreSQL tables in migration 0002 are schema groundwork only. Existing services still use JSONB snapshots; atomic transactional order/ledger persistence and multi-instance concurrency are not implemented.
- Authentication/RBAC and WebSocket streaming are not implemented. Keep the API local/private and never expose it publicly or connect real trading accounts.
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

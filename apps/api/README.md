# Virtual Trading Office API

NestJS API. Trading and order execution are paper-only. Public Binance ticker data is polled every five seconds by default; set `MARKET_DATA_PROVIDER=simulated` to opt into the synthetic random-walk feed. Optional PostgreSQL currently persists JSONB snapshots for single-instance development; normalized tables are schema groundwork only.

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
- `GET /portfolio` — cash, market-valued equity, positions, realized/unrealized P&L and fees.
- `GET /orders`, `POST /orders` — risk-checked paper orders.
- `GET /events` — recent office event journal.
- `GET /market` — quote snapshot with `BINANCE` or `SIMULATED` source and `CONNECTING` / `RUNNING` / `STALE` health status. Binance is the default public market-data provider.
- `GET /market/:symbol/history?limit=100` — recent sampled price history; use `BTC-USD`, `ETH-USD`, or `SOL-USD`.
- `POST /market/candles` — validate/import caller-supplied historical OHLC candles by allowlisted symbol and timeframe.
- `GET /market/candles?symbol=BTC/USD&timeframe=1h` — retrieve the latest stored historical candles.
- `GET /automation/status`, `POST /automation/start`, `POST /automation/stop` — control the automated paper strategy runner.
- `POST /risk/kill-switch`, `POST /risk/resume` — global paper order breaker.
- `POST /backtests` — run and save a historical candle simulation using caller-supplied OHLC JSON (30–20,000 candles).
- `GET /backtests` — list the latest 50 saved backtest runs (local operator history; authentication is not yet implemented).

## Backtest request example
```json
{
  "strategy": "Trend following",
  "candles": [
    { "timestamp": "2025-01-01T00:00:00.000Z", "open": 100, "high": 102, "low": 99, "close": 101 }
  ],
  "options": { "startingCashUsd": 10000, "feeRate": 0.001, "slippageBps": 5, "positionFraction": 0.25 }
}
```
The example candle above is illustrative only; submit at least 30 chronologically ordered candles with valid OHLC relationships.

## Automated strategies
Agents with ACTIVE status are evaluated every 10 seconds after the operator explicitly starts the runner. Supported strategy names are matched to deterministic rules: EMA trend, momentum, RSI/mean reversion, breakout, volatility momentum, and simple scalper momentum. Each agent trades only its configured symbol, only long positions, with a $300 target notional, its configured risk budget, a 2-minute cooldown, and the existing global order/loss caps. Signals and simulated order outcomes are journaled.

## Safety and limitations
- Binance market data is public quote data, not broker connectivity. It is polled over REST every five seconds; the chart is a sampled price line, not exchange-native OHLC candles or a WebSocket stream. Set `MARKET_DATA_PROVIDER=simulated` for a synthetic demo.
- Paper orders simulate immediate market fills with a fixed 4 bps spread and 2 bps adverse slippage around the supplied reference price, plus a 0.10% fee. This remains simplified: no depth/size impact, partial fills, queue position, exchange latency or funding costs.
- Backtests use supplied candles and a simplified next-candle-open fill model with fixed slippage/fees. The latest 50 summaries/results and imported candle batches are persisted through the existing JSONB snapshot store when PostgreSQL is configured. Candle imports are operator-supplied, not fetched from a provider. No user identity, walk-forward validation or benchmark exists.
- Live order execution and broker/exchange trading APIs are not implemented. If the market feed is stale or unavailable, the automated paper runner refuses to start or stops on its next cycle.
- PostgreSQL JSONB snapshot persistence remains single-instance only. Migration 0002 defines normalized tables but current services do not use them; transaction-safe order/ledger writes are still pending.
- No authentication is implemented. Keep the API local/private and never connect this prototype to real accounts.

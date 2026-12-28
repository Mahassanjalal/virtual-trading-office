# Virtual Trading Office API

NestJS API. Current implementation is paper-only, in-memory, and uses an explicitly synthetic random-walk market feed. All state resets on API restart.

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
- `GET /agents`, `GET /agents/:id`, `POST /agents`, `PATCH /agents/:id/status`.
- `GET /portfolio` — cash, market-valued equity, positions, realized/unrealized P&L and fees.
- `GET /orders`, `POST /orders` — risk-checked paper orders.
- `GET /events` — recent office event journal.
- `GET /market` — synthetic quote snapshot; source is explicitly SIMULATED.
- `GET /market/:symbol/history?limit=100` — synthetic tick history; use `BTC-USD`, `ETH-USD`, or `SOL-USD`.
- `GET /automation/status`, `POST /automation/start`, `POST /automation/stop` — control the automated paper strategy runner.
- `POST /risk/kill-switch`, `POST /risk/resume` — global paper order breaker.

## Automated strategies
Agents with ACTIVE status are evaluated every 10 seconds after the operator explicitly starts the runner. Supported strategy names are matched to deterministic rules: EMA trend, momentum, RSI/mean reversion, breakout, volatility momentum, and simple scalper momentum. Each agent trades only its configured symbol, only long positions, with a $300 target notional, its configured risk budget, a 2-minute cooldown, and the existing global order/loss caps. Signals and simulated order outcomes are journaled.

## Safety and limitations
- Market prices are a synthetic random walk, not real exchange data and not suitable for testing strategy profitability.
- Orders simulate instant fills at the latest synthetic price with a 0.10% fee. No spread, slippage, partial fills or latency.
- Live mode and broker/exchange execution are not implemented.
- Agents, prices, orders, positions and events are in-memory and reset on restart. This is not yet production-ready or multi-instance safe.
- No authentication is implemented. Keep the API local/private and never connect this prototype to real accounts.

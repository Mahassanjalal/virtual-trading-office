# Virtual Trading Office API

NestJS modular API. The current implementation is paper-only and uses seeded agent data and in-memory state. Restarting the API resets agents created during runtime, orders, positions, portfolio, and events.

## Run locally
From repository root:
```bash
pnpm install
pnpm --filter @vto/api dev
```
API defaults to http://localhost:3000/api/v1. The web dev server defaults to http://localhost:5173. Set `WEB_ORIGIN` and `API_PORT` in your local environment if needed.

## Endpoints
- `GET /health` — mode, kill-switch and storage status.
- `GET /agents`, `GET /agents/:id` — agent list/detail.
- `POST /agents` — create agent (new agents start PAUSED).
- `PATCH /agents/:id/status` — change state to ACTIVE/WATCHING/PAUSED/STOPPED.
- `GET /portfolio` — paper account snapshot.
- `GET /events` — recent office event journal.
- `GET /orders` — recent paper orders.
- `POST /orders` — submit a paper proposal; validated and risk checked before simulated fill.
- `POST /risk/kill-switch` — block new paper orders.
- `POST /risk/resume` — resume paper orders (live execution remains unavailable).

Example paper proposal:
```json
{
  "agentId": "agent-01",
  "symbol": "BTC/USD",
  "side": "BUY",
  "quantity": 0.001,
  "limitPrice": 50000,
  "idempotencyKey": "d2bb4db0-53d8-4d18-97a6-6ab4cb22f12e"
}
```

## Safety/limitations
- API forces PAPER mode; no live broker or exchange adapters are present.
- Every order is checked by deterministic risk logic; rejected orders carry reason codes.
- Configured prototype cap is $500 notional/order, 100 filled orders/day, $500 realized loss/day, and a global kill switch.
- Short selling is disabled; SELL requires a held quantity.
- Fees are modeled at 0.10%; fills are simulated at submitted limit price with no market data, spread, slippage, or partial fills.
- State is in-memory and not safe for production or multi-instance deployments.
- No authentication yet: do not expose this API to the public internet or connect it to real accounts.

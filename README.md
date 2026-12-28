# Virtual Trading Office

A private AI-assisted automated trading workstation inspired by a 3D virtual trading floor. Individual virtual traders will represent software strategy agents, with portfolios, decision journals, deterministic risk controls, paper execution, and eventually carefully gated broker/exchange integrations.

> **Safety-first:** synthetic demo and paper trading are the defaults. Live trading is disabled by design. This project does not promise profits or provide investment advice.

## Current implementation
- Product plan, architecture, requirements, roadmap, safety policy, ADR, and coding-agent instructions.
- pnpm workspace and strict TypeScript React/Vite/React Three Fiber web prototype.
- Screenshot-inspired 3D office with 8 selectable synthetic agent desks, camera controls, trader profile, dashboard, and activity feed.
- NestJS API with seeded agent registry, status management, typed shared contracts, portfolio/event endpoints, and paper order submission.
- Synthetic random-walk quote feed for BTC/ETH/SOL with tick history and mark-to-market equity/unrealized P&L.
- Deterministic strategy signal engine (EMA trend, momentum, RSI/mean reversion, breakout, volatility momentum and simple scalper) plus operator-controlled automated paper runner.
- Agent-isolated long positions, office controls to activate/pause agents, and UI controls for starting/stopping strategy automation.
- Deterministic independent paper risk gate: allowlisted symbols, per-order notional cap, daily order count/loss limits, agent state checks, no short selling, and global kill switch.
- In-memory paper ledger, idempotent order submission, simulated fills and fees.
- Optional PostgreSQL JSONB snapshot persistence for agent registry, paper orders, ledger, events, and synthetic market history; Redis is reserved for future queue/cache use.

## Important limitations
The API is paper-only and uses synthetic market prices, not live market data. The strategy runner must be explicitly started by the operator and runs deterministic indicators, not AI/LLM decision-making. Orders fill instantly at the synthetic price with a simple fee model; spread, slippage, partial fills and latency are not modeled. API state is in memory and resets on restart. Authentication and database persistence are not implemented, so keep it local/private and do not connect real accounts. No live trading or real-money execution exists.

## Documentation
- [Project plan](docs/PROJECT_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Trading safety](docs/TRADING_SAFETY.md)
- [Roadmap/status](docs/ROADMAP.md)
- [API setup and endpoint reference](apps/api/README.md)
- [Agent instructions](AGENTS.md)
- [Claude Code guide](CLAUDE.md)
- [Copilot instructions](.github/copilot-instructions.md)

## Stack
TypeScript · pnpm · React · Vite · Three.js · React Three Fiber · Drei · NestJS · shared contracts/domain · PostgreSQL · Prisma (planned) · Redis · WebSockets (planned) · Docker

## Local development
Prerequisites: Node.js active LTS and pnpm.

```bash
pnpm install
pnpm dev
```
Web UI: http://localhost:5173

In another terminal:
```bash
pnpm --filter @vto/api dev
```
API: http://localhost:3000/api/v1/health

Start local infra when persistence/cache integration is being developed:
```bash
docker compose up -d postgres redis
```

## Checks
```bash
pnpm --filter @vto/contracts build
pnpm --filter @vto/trading-domain build
pnpm --filter @vto/api build
pnpm --filter @vto/trading-domain test
pnpm --filter @vto/api test
pnpm --filter @vto/web build
```

## Next milestone
Persist agents/orders/ledger/audit in PostgreSQL using Prisma migrations; add authenticated operator actions, WebSocket office updates, frontend API integration, market-data abstractions, and realistic paper fills. Strategy automation and live provider integration remain separately gated.

## License
Not yet selected. Do not assume this repository is open for reuse until a license is added.

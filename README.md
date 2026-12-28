# Virtual Trading Office

A private AI-assisted automated trading workstation inspired by a 3D virtual trading floor. Individual virtual traders will represent software strategy agents, with portfolios, decision journals, deterministic risk controls, paper execution, and eventually carefully gated broker/exchange integrations.

> **Safety-first:** synthetic demo and paper trading are the defaults. Live trading is disabled by design. This project does not promise profits or provide investment advice.

## Current implementation
- Product plan, architecture, requirements, roadmap, safety policy, ADR, and coding-agent instructions.
- pnpm workspace and strict TypeScript React/Vite/React Three Fiber web prototype.
- Screenshot-inspired 3D office with 8 selectable synthetic agent desks, camera controls, trader profile, dashboard, and activity feed.
- NestJS API with seeded agent registry, status management, typed shared contracts, portfolio/event endpoints, and paper order submission.
- Deterministic independent paper risk gate: allowlisted symbols, per-order notional cap, daily order count/loss limits, agent state checks, no short selling, and global kill switch.
- In-memory paper ledger, idempotent order submission, simulated fills and fees.
- PostgreSQL + Redis local Docker Compose services ready for upcoming persistence and queue integration.

## Important limitations
The API is paper-only and has no exchange or broker integration. Orders fill at the submitted limit price in simulation, with a simple fee model; there is no live market feed, slippage, partial fills, or strategy scheduler yet. API state is in memory and resets on restart. Authentication is not implemented, so do not expose the API publicly. No live trading or real-money execution exists.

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

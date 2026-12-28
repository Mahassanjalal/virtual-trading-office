# Virtual Trading Office

A private AI-assisted automated trading workstation inspired by a 3D virtual trading floor. Individual virtual traders will represent real strategy agents, with portfolios, decision journals, risk controls, paper execution, and eventually carefully gated broker/exchange integrations.

> **Safety-first:** synthetic demo and paper trading are the defaults. Live trading is disabled by design and will require explicit opt-in, safety review, tested integrations, and strict limits. This project does not promise profits or provide investment advice.

## What's in the repository now
- Product plan, architecture, requirements, roadmap, and trading-safety policy.
- Coding-agent guidance for Codex/Claude Code and GitHub Copilot.
- pnpm workspace and strict TypeScript React/Vite web scaffold.
- First interactive procedural 3D office prototype with 8 agent desks, selection, camera orbit/zoom, dashboard, activity feed, and explicit synthetic-data labeling.

**Current prototype caveat:** the office is client-side demo data. It does not yet connect to an API, market data, persistence, or an exchange. The pause/resume control affects the demo display only.

## Documentation
- [Project plan & scope](docs/PROJECT_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Trading safety policy](docs/TRADING_SAFETY.md)
- [Roadmap & status](docs/ROADMAP.md)
- [Agent instructions](AGENTS.md)
- [Claude Code guide](CLAUDE.md)
- [Stack/safety ADR](docs/decisions/ADR-0001-stack-and-safety.md)

## Stack
TypeScript · pnpm · React · Vite · Three.js · React Three Fiber · Drei · NestJS · PostgreSQL · Prisma · Redis · WebSockets · Docker · GitHub Actions

## Local development
Prerequisite: Node.js active LTS and pnpm.

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173.

```bash
pnpm --filter @vto/web build
pnpm --filter @vto/web typecheck
```

## Roadmap
See [docs/ROADMAP.md](docs/ROADMAP.md). The next vertical slice is the NestJS API + typed agent/order domain and an event stream, followed by a deterministic risk engine and complete paper-trading lifecycle.

## License
Not yet selected. Do not assume this repository is open for reuse until a license is added.

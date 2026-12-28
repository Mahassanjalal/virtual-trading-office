# ADR-0001: TypeScript Monorepo, Modular Backend, Paper-First

- Status: Accepted
- Date: 2026-12-28

## Context
Product combines 3D web office, strategy agents, realtime events, persistence, risk controls, and eventual provider integration. Owner prefers TypeScript end-to-end. Initial build must avoid real-money exposure.

## Decision
- pnpm + strict TypeScript.
- React + Vite + React Three Fiber/Three.js + Drei.
- NestJS modular monolith.
- PostgreSQL + Prisma authoritative; Redis cache/events/queues only.
- REST + typed WebSocket.
- Normalize market/strategy/signal/order/fill/portfolio/risk behind provider ports.
- Demo and paper default; live is a later explicit gate.
- Deterministic risk is independent of strategy and LLM.

## Consequences
Shared language/contracts reduce integration friction; modular monolith is easier to operate than premature microservices. R3F provides reusable interactive scene components; keep React/R3F major versions compatible. NestJS promotes modular/testable boundaries. Paper simulation cannot imply profitability. Risk must be layered and independent.

## References
- [React Three Fiber introduction](https://r3f.docs.pmnd.rs/getting-started/introduction)
- [NestJS architecture](https://docs.nestjs.com/applications/architecture)
- [FIA automated trading risk controls](https://www.fia.org/sites/default/files/2024-07/FIA_WP_AUTOMATED%20TRADING%20RISK%20CONTROLS_FINAL_0.pdf)

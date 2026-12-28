# Coding Agent Instructions — Virtual Trading Office

## Mission
Build a private, safety-first automated trading workstation with a convincing 3D virtual office inspired by the user's reference screenshot. Avatars represent actual software strategy agents; the office reflects backend state and is not the trading engine itself.

## Read before every task
Read `docs/PROJECT_PLAN.md`, `docs/ARCHITECTURE.md`, `docs/TRADING_SAFETY.md`, relevant ADRs, and existing code/tests before changing anything.

## Stack
- Strict TypeScript and pnpm workspace monorepo.
- Frontend: React, Vite, Three.js via React Three Fiber and Drei.
- Backend: NestJS modular monolith first; don't split into microservices without measured need.
- PostgreSQL + Prisma as source of truth; Redis for cache, queues, and ephemeral coordination only.
- REST commands/queries + typed WebSocket events.
- Tests: unit, integration, provider-contract, deterministic strategy, and Playwright critical flows.

## Non-negotiable trading safety
- Demo/synthetic and paper modes are defaults. Live mode is disabled by default and cannot be enabled by an agent, AI output, missing env var, or UI shortcut.
- No secrets in source, logs, browser bundles, prompts, fixtures, or commits.
- Every order passes independent deterministic pre-trade risk checks. LLM output is never trusted as executable order input.
- Implement idempotency, order lifecycle, reconciliation, audit trail, rate limits, and kill switch before live execution.
- Use synthetic/fake data unless a provider is explicitly configured. Label simulation clearly.
- Never claim mock, backtest, or paper returns prove profitability. Include fees, slippage, drawdown, and assumptions.
- Live trading requires explicit owner opt-in, safety review, tests, operational monitoring, and documented risk acceptance.

## Workflow
1. Inspect repository and relevant files; never assume state.
2. Check task against plan and safety requirements.
3. Deliver a small, complete vertical slice rather than disconnected placeholders.
4. Add/update tests, validation, docs, and observability.
5. Run format, lint, typecheck, tests, and build where possible. Never claim checks passed unless run.
6. Review security, performance, accessibility, mobile behavior, and accidental live-order paths.
7. Commit focused changes on feature branches; group related multi-file work into feature-wise commits rather than one commit per file. Never force-push or rewrite history.\n8. GitHub Actions CI is temporarily removed at the owner's request; do not recreate it until explicitly requested.
9. Update roadmap status accurately.

## Performance defaults
Avoid rerendering the entire 3D scene per market tick; batch/throttle UI updates and isolate canvas state. Use WebSocket backpressure/reconnect/stale-state handling. Debounce search, paginate history, lazy-load assets, use WebP, fix N+1 queries, index query paths, and bound queues. Optimize repeated scene geometry/materials, cap pixel ratio, provide reduced-motion and 2D fallback.

## Definition of done
Acceptance criteria met, tests/docs updated, safe defaults intact, and status accurately reported.
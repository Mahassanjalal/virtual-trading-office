# Virtual Trading Office

A private, safety-first trading workstation prototype with a 3D virtual office, deterministic strategy agents, simulated paper execution, exchange OHLC charts and portfolio analytics.

> **Simulation only:** live trading and broker/exchange execution are not implemented. Public market data is not an execution connection, and simulated performance is not evidence of profitability or future performance.

## Implemented
- React/Vite/Three.js virtual office with agent desks, portfolio view, event journal and operator kill switch.
- NestJS API and shared TypeScript contracts.
- Public Binance BTC/USD, ETH/USD and SOL/USD quote polling with provider health and stale-feed detection.
- Binance historical OHLC ingestion for 1m, 5m, 15m, 1h, 4h and 1d candles.
- Exchange OHLC candlestick chart and Socket.IO live tick updates with automatic browser reconnection and REST fallback.
- Deterministic EMA, momentum, RSI/mean-reversion, breakout and volatility strategies with validated per-agent parameters, audited immutable config revisions, agent creation/config editor/history UI and shared automation/backtest evaluator; paper runner requires explicit operator start.
- Long-only paper orders with allowlists, notional/order/loss checks, idempotency, fees, fixed spread and slippage.
- PostgreSQL transactions for paper orders, fills, cash balances, ledger entries and positions, with account-row locking and account-scoped idempotency.
- Account-keyed portfolio, position, fee, P&L, order-count, event and kill-switch state; account snapshots refresh from PostgreSQL before risk decisions and automation cycles.
- Owner-only paper-account provisioning, membership-based login/account selection, member assignment/revocation and route-level RBAC.
- Account-scoped order caches, backtest histories, normalized reconciliation and per-account automation leases.
- GTC limit paper orders with pending/partial/filled/cancelled/rejected states, transactional fill/ledger/position updates and deterministic partial-liquidity matching.
- Scheduled candle ingestion, bounded gap repair, secondary public Binance endpoint fallback and PostgreSQL LISTEN/NOTIFY market WebSocket fan-out.
- Walk-forward out-of-sample evaluation with sequential folds, compounded returns and buy-and-hold benchmark comparison.
- Append-only audit events for authentication, membership changes, research proposals and governance actions.
- Human-governed strategy proposals with independent approval/rejection and paper deployment that creates a PAUSED agent.
- AI-assisted strategy proposal generation through an allowlisted OpenAI-compatible provider, strict output validation, token/cost metadata, failure audit, account-level daily/concurrency budgets and mandatory independent human approval.
- Prometheus-format operational metrics and readiness checks.
- Latest PR #3 CI passed build, typecheck, lint and PostgreSQL 16-backed tests, including the AI research provider and governance tests.

## Important limitations
- Paper-only. No broker adapter, broker credentials, broker order route or real-money execution. `LIVE_TRADING_ENABLED=false` remains mandatory.
- GTC orders use a simplified simulated-liquidity model (up to 25% of remaining quantity per automation cycle), not exchange depth, queue priority, latency or realistic market impact.
- Market WebSocket events contain public market data only. Private account-event WebSocket delivery is not implemented.
- Metrics are basic process/application counters; distributed tracing, structured logs, alert routing and SLO dashboards remain outstanding.
- AI research generation creates a proposal only. It does not approve, deploy, activate agents or submit orders. Evidence URLs are user-supplied references and are not independently fetched or verified. Model evaluation and prompt red-team pipelines remain outstanding. AI proposal parameters are not automatically translated into runtime strategy config; manual agent API creation supports validated strategy-specific config.
- Provider token cost is only estimated when both input and output per-million token rates are configured.
- Deep historical pagination/backfill and comprehensive provider failover testing remain outstanding.

## Local development
Prerequisites: Node.js 22 LTS and pnpm 9.

```bash
cp .env.example .env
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

GitHub Actions runs build, typecheck, lint and tests against PostgreSQL 16 for pull requests.

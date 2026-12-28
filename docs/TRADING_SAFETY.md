# Trading Safety & Security Policy

Required system constraints.

## Modes
- Demo: synthetic data/events, no provider or credentials.
- Paper: configured market data, simulated execution, virtual ledger.
- Shadow: live data and generated proposals/orders recorded, no external submission.
- Live: real execution; disabled in all initial builds and requires separately reviewed config and explicit operator action.

Mode is explicit, visible, persisted, and server validated. Unknown mode, missing config, stale data, provider outage, risk-service failure, or account inconsistency must fail closed to no new orders. Never infer live mode from missing env vars or default to live.

## Independent pre-trade checks
Instrument allowlist/session rules; finite positive quantity/notional and precision; max order notional and per-symbol exposure; portfolio exposure and open positions; daily realized+unrealized loss cap and drawdown; per-agent/global allocation; rate/cooldown; price deviation and stale data; idempotency/conflicting orders; provider health/clock/account reconciliation; approved strategy/risk config version.

Checks are deterministic, tested, and independent of LLM. Strategy or AI supervisor cannot override risk rejection.

## Circuit breakers
Global kill switch; per-agent pause/stop; daily loss/drawdown breakers; stale-data/provider disconnect breaker; repeated error/rejection breaker; safe restart paused until reconciliation and explicit resume. Emergency actions are audited and prominent.

## Live release gate
1. Owner chooses provider, asset class, account, and scope.
2. Credentials server-side encrypted/redacted; never request withdrawal permissions.
3. Provider contract tests plus failure/reconnect/timeout/retry tests.
4. Idempotency, partial fills, cancels, rejects, reconciliation, and ledger verified.
5. Hard caps, allowlists, kill switch, monitoring and alerts operational.
6. Paper/shadow reviewed; no profitability promise.
7. Owner explicitly approves real execution risk.
8. Provider terms, data rights, legal/regulatory obligations assessed.

## AI policy
LLM may research, summarize, explain, and propose. It cannot directly call live order API or change hard risk limits. Output is parsed into constrained schema, checked for freshness/evidence, then deterministic risk checked. News/web/provider/user text is untrusted (prompt injection). Log model/version/input references/decision with redaction. Timeout/cost/fallback must never trigger orders.

## Operations
Keys never enter git, frontend env, logs, prompts, or telemetry. Use read-only data keys first; live keys least-privileged, withdrawals disabled, IP restrictions where supported. Audit mode changes, bot starts/stops, strategy/config updates, risk decisions, orders, and kill switch. Backups, recovery drills, security scans, and alerting required before live mode.
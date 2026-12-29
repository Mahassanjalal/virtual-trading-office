# Operations Runbook

Paper-only operations for the Virtual Trading Office. Live trading stays disabled (`LIVE_TRADING_ENABLED=false`); nothing here enables real orders.

## Runtime

| Piece | Default | Notes |
|---|---|---|
| API | `API_PORT=3001` | NestJS, PostgreSQL-backed when `DATABASE_URL` is set |
| Web | `WEB_PORT=5173` (preview often 3000) | Vite dev server; proxy `/api` to `VTO_API_TARGET=http://127.0.0.1:3001` |
| Database | PostgreSQL | Embedded PostgreSQL is used only for local development |
| Market data | Binance public REST/socket | Never contains account keys |

Start commands:

```bash
# API (needs .env)
set -a; . ./.env; set +a
API_PORT=3001 node apps/api/dist/main.js

# Web
VTO_API_TARGET=http://127.0.0.1:3001 VTO_ALLOWED_HOSTS=<exact-preview-host> \
  pnpm --filter @vto/web dev --port 3000
```

On a deployed preview, put the exact public hostname in `VTO_ALLOWED_HOSTS` (comma-separated). Do not commit public hostnames or set `allowedHosts: true`.

## Health and metrics

- `GET /api/v1/health` — paper mode, live flag, kill switch, storage backend, uptime.
- `GET /api/v1/health/ready` — database readiness; returns non-200 when PostgreSQL is required but unavailable.
- `GET /api/v1/health/metrics` — Prometheus text format. Account-scoped metrics use account labels and never contain emails or secrets.
- `vto_risk_breaker_active{account_id,breaker}` — `1` while a persisted breaker is active. Reset requires an owner, admin or operator.

Example alert rules (adapt names and thresholds to your Prometheus setup):

```yaml
groups:
  - name: vto-paper
    rules:
      - alert: VtoApiDown
        expr: up{job="vto-api"} == 0
        for: 2m
        labels: { severity: critical }
        annotations: { summary: "VTO API is down; paper automation is stopped." }
      - alert: VtoRiskBreakerActive
        expr: vto_risk_breaker_active > 0
        for: 1m
        labels: { severity: warning }
        annotations: { summary: "Risk breaker {{ $labels.breaker }} active on {{ $labels.account_id }}. Investigate, then reset deliberately." }
      - alert: VtoReconciliationDrift
        expr: increase(vto_reconciliation_issues_total[10m]) > 0
        for: 5m
        labels: { severity: warning }
        annotations: { summary: "Ledger reconciliation found drift; new paper orders fail closed until fixed." }
```

If a metric does not exist in your build, keep the alert rule out rather than inventing data. Confirm metric names on `/health/metrics` first.

## Logs and request correlation

The API writes one JSON line per request:

```json
{"ts":"2026-…","level":"info","msg":"http_request","requestId":"…","method":"GET","path":"/api/v1/orders","status":200,"durationMs":8}
```

- Only method, path (no query string), status, duration and request id are logged. Headers, bodies, tokens, cookies, emails and passwords are never logged.
- A caller may send `X-Request-Id` (8–64 safe characters); the API returns the accepted or generated id in the same header. Trace a user report by this id.
- Nest error/warn logs remain separate. Do not add secrets or full request bodies to log messages.

## Risk breakers

Breakers: `DAILY_LOSS`, `DRAWDOWN`, `ORDER_RATE`, `EXECUTION_ERRORS`, `STALE_MARKET_DATA`.

1. A risk rejection or blocked fill trips the matching breaker and writes `vto_breaker_events` and the audit journal.
2. An active breaker blocks all new orders and fills until reset, even if the policy is later loosened.
3. Investigate the cause first: audit journal, order blotter, reconciliation, market feed status.
4. Only an owner, admin or operator can reset: `POST /api/v1/risk/breakers/:breaker/reset`, or the Reset button on Risk & Safety.
5. Resetting does not replay blocked orders. It only removes the persisted block.

## Automation stop safety

- `POST /automation/start` writes `vto_automation_state.running=true` and bumps `run_generation`.
- Every automation order and fill carries that generation. `POST /automation/stop` waits for the in-flight cycle, then commits `running=false` and a new generation.
- A cycle that was already in flight cannot commit an order or fill after the stop commits: the locked transaction sees the generation mismatch and rejects with `AUTOMATION_STOPPED`.
- On restart, runners do not auto-start. Pending orders stay pending, the kill switch stays active, and breakers stay active.

## Reconciliation

`GET /api/v1/orders/reconciliation` compares orders, fills, cash ledger, positions and balances. If drift exists, new paper orders fail closed. Fix data only through normal application flows or a reviewed migration; never patch balances by hand.

## Audit journal

`GET /api/v1/audit?action=…&search=…&from=…&to=…&limit=…&offset=…` (owner/admin) searches the append-only account journal. Newest first, limit capped at 100. Use it for breaker resets, policy changes, role changes and deployments.

## Backup and restore drill

Requires `DATABASE_URL` and the migration set applied (the script refuses to run if migration 0018 is missing).

```bash
set -a; . ./.env; set +a
node apps/api/scripts/backup-restore-drill.mjs
```

What it does:

1. Writes every public table to NDJSON under `/tmp/vto-backup-<timestamp>/` with a manifest of row counts and columns.
2. Recreates tables in a throwaway schema (`vto_drill_<hex>`), reloads every row, and compares table counts plus cash, order and ledger totals.
3. Drops the drill schema. Live tables are not modified.

Last local result (2026-12-29): 27 tables, 23 orders, cash total 142255.21 — restore verified.

For production, keep the NDJSON artifact or use `pg_dump`/PITR on the managed database, store backups encrypted off-site, and run this drill on a schedule. This script proves logical export/reload, not point-in-time recovery.

Restore procedure:

1. Stop automation and the API.
2. Create an empty database or schema from the backup provider.
3. Load the dump with the provider's tooling (`pg_restore` for custom-format dumps).
4. Apply migrations only if the dump predates them.
5. Start the API, check `/health/ready`, reconciliation and breakers.
6. Start the web app, sign in and verify balances, orders and the audit journal before starting automation.

## Incident checklist

1. Stop automation (or activate the kill switch). Do not delete rows to "fix" state.
2. Capture the `X-Request-Id`, audit entries, breaker state and reconciliation report.
3. If market data is stale or the provider is down, keep automation stopped; stale data rejects orders by design.
4. If the database is unavailable, the API fails closed; paper orders cannot be accepted.
5. After the fix, verify reconciliation, reset only justified breakers, then restart automation deliberately.

## Limits

- Fills are simulated with a synthetic order book (five levels, partial fills per cycle, dust sweep). Queue priority, latency and real depth are simplified.
- Paper or backtest results do not prove future profit. All returns include explicit fees, spread and slippage assumptions.
- CI is removed at the owner's request; checks are run locally.

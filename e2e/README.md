# Browser end-to-end tests

Playwright specs for the paper app. They need a running PostgreSQL database, API and web server:

```bash
# terminal 1 (from repository root)
set -a; . ./.env; set +a
API_PORT=3001 node apps/api/dist/main.js

# terminal 2
VTO_API_TARGET=http://127.0.0.1:3001 pnpm --filter @vto/web dev --port 3000
```

Then run the suite:

```bash
# normal machine with Chromium system libraries
pnpm exec playwright install chromium
E2E_BASE_URL=http://127.0.0.1:3000 pnpm test:e2e

# VM without Chromium system libraries (no root): extracts local library copies first
scripts/run-e2e.sh
```

Environment: `E2E_BASE_URL` (web, default `http://127.0.0.1:3000`), `E2E_API_URL` (API, default `http://127.0.0.1:3001/api/v1`), `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` (default local admin). Specs create throwaway role users with `POST /auth/users` and never submit live orders.

## Specs

- `auth.spec.ts`: anonymous redirect, sign-in and floor/risk/agents pages, invalid stored token returns to login with a message, wrong password error.
- `roles.spec.ts`: VIEWER and RESEARCHER cannot start the runner or create agents and cannot see the audit journal; OPERATOR can use runner controls and create agents but has no audit search.
- `offline.spec.ts`: research panel shows API OFFLINE and disables generation when the API is unreachable; risk panic controls stay visible but disabled while offline.

Last run (2026-12-29, local PostgreSQL + API 3001 + Vite 3000): **8 passed**.

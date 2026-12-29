# Web app

React + Vite + React Three Fiber paper-trading workstation. All balances, agents, orders, events and risk state come from the authenticated NestJS API; the 3D office is a visualization of backend state, not a trading engine. The unauthenticated demo screen is never shown after sign-in, and trading controls are disabled when the API is unavailable.

## Run

From repository root: `pnpm install`, then start PostgreSQL (`docker compose up -d postgres redis`), set `.env` (including `VTO_BOOTSTRAP_ADMIN_EMAIL` and `VTO_BOOTSTRAP_ADMIN_PASSWORD`), then `pnpm dev:api` and `pnpm dev`. Open http://localhost:5173.

The Vite dev server proxies `/api` and `/socket.io` to the API target (`VTO_API_TARGET`, default `http://localhost:3000`; use `http://127.0.0.1:3001` when the API runs on 3001). Set `VITE_API_BASE_URL` only when the API is hosted on another origin. `server.allowedHosts` is empty by default (localhost and direct IPs only); a preview deployment must pass its exact hostname list with `VTO_ALLOWED_HOSTS` when starting Vite.

## Structure

- `main.tsx`, `App.tsx`, `auth/AuthContext.tsx`: router (React Router), session state and protected layout.
- `account/AccountContext.tsx`: one shared account snapshot (risk, agents, portfolio, events, market, automation, reconciliation, policy, orders, breakers) polled every 5 seconds, plus operator actions. A 401 expires the session and returns to sign-in.
- `components/AppShell.tsx`, `components/PageHeader.tsx`: sidebar navigation, top bar with live status and paper P&L, responsive layout.
- `pages/`: `TradingFloorPage` (home), `DashboardPage`, `MarketPage`, `OrdersPage`, `AgentsPage`, `ResearchPage`, `BacktestsPage`, `TeamPage`, `RiskPage`, `LoginPage`. Non-floor pages are lazy-loaded.
- `floor/`: `FloorScene.tsx` (lazy-loaded React Three Fiber office), `Floor2D.tsx` (accessible fallback), `chat.ts` (live agent dialogue derived from market data, strategy settings and account events), `layout.ts` (desk and huddle positions).
- Feature panels (`OrdersPanel`, `AgentConfigPanel`, `AgentCreationPanel`, `MemberManagementPanel`, `ResearchPanel`, `BacktestPanel`, `MarketChart`) are mounted inside their pages. Risk & Safety adds a persisted breaker table (reset and history) and an owner/admin audit journal with filters and pagination; Agents adds a decision-trace panel; Research adds evidence-verification labels, a re-check action and deploy-validation details; Market shows a prominent degraded-feed banner.

## AI Trading Floor

- The default route is the floor. Agents stand at desks, type when active and the runner is on, walk to a colleague to talk, and return to their desk.
- Floor talk is a simulated, client-side dialogue between two agents. It uses real symbols, quotes, strategy parameters, policy version and recent backend events (fills, rejections, kill switch, runner state). It never creates orders and is not model output.
- Controls: start/stop paper bots, account kill switch/resume, 3D/2D view, camera presets (overview, follow selected, top). Clicking an agent (tag or avatar) selects it and opens the Agent tab.
- Side panel tabs: Agent (profile, P&L, positions, open orders, risk budget, status toggle, strategy configuration, agent activity), Floor talk (live chat thread), Events (account event journal).
- The 3D bundle is split from the main bundle. `prefers-reduced-motion` starts in the 2D view and disables walking animations; the user can switch views at any time.

## Scope and limitations

- Paper mode only. No broker adapter, broker credentials or real-money order route.
- Private account events are not streamed over WebSocket; the socket feed is public market data only. Account state refreshes over REST every 5 seconds.
- Floor talk is illustrative of agent state and is regenerated on each visit; it is not persisted and does not feed decisions.

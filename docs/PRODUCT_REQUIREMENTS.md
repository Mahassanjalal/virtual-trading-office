# Product Requirements

## Navigation
Office (default); Agents searchable/paginated; Portfolio; Orders; Strategies; Risk & Settings; Decision Journal.

## Office
Wide/isometric 3D floor inspired by screenshot, not copying proprietary artwork/assets. Modern glass partitions, desk/monitor/chair/avatar/plant details, central wall display. Each agent has distinct identity/status. Labels readable and selected trader opens profile. Visual movement/lines map to actual events only. Camera controls, mute default, responsive scene and accessible 2D list.

## Metrics
Equity, realized/unrealized P&L, fees, return, drawdown, gross/net exposure, daily P&L vs loss cap, agent health, mode, open positions/orders, provider health. Persistent mode label: demo/paper/shadow/live.

## Agent details
Name/ID, role, strategy/version, market/timeframe, state/heartbeat, capital/exposure/risk budget, signal history, decisions, positions, orders, P&L/errors. Start/stop/config are authenticated, validated, and audited.

## Quality
Correctness, security, and auditability outrank visual polish. No hidden live mode or simulated-performance claims. Design loading/empty/disconnected/stale/error/degraded states. Animation must not block risk/order processing. UI data comes from API contracts; demo data isolated and visibly labeled.
-- VTO 0002: normalized persistence schema foundation.
-- The current services still use vto_state snapshots. Do not switch reads/writes
-- to these tables until the transactional repository migration is implemented.
CREATE TABLE IF NOT EXISTS vto_accounts (
  account_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode = 'PAPER'),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vto_agents (
  agent_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  symbol TEXT NOT NULL,
  strategy TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','WATCHING','PAUSED','STOPPED')),
  risk_budget_usd NUMERIC(18,8) NOT NULL CHECK (risk_budget_usd > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_agents_account_status_idx ON vto_agents(account_id, status);

CREATE TABLE IF NOT EXISTS vto_orders (
  order_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  agent_id TEXT REFERENCES vto_agents(agent_id),
  idempotency_key TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY','SELL')),
  quantity NUMERIC(28,12) NOT NULL CHECK (quantity > 0),
  limit_price NUMERIC(28,12) NOT NULL CHECK (limit_price > 0),
  fill_price NUMERIC(28,12),
  fees_usd NUMERIC(18,8) NOT NULL DEFAULT 0 CHECK (fees_usd >= 0),
  status TEXT NOT NULL CHECK (status IN ('FILLED','REJECTED')),
  mode TEXT NOT NULL CHECK (mode = 'PAPER'),
  risk_decision JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vto_orders_account_idempotency_uq UNIQUE(account_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS vto_orders_account_created_idx ON vto_orders(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vto_orders_agent_created_idx ON vto_orders(agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vto_ledger_entries (
  entry_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  order_id UUID REFERENCES vto_orders(order_id),
  agent_id TEXT REFERENCES vto_agents(agent_id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('BUY_FILL','SELL_FILL','FEE','ADJUSTMENT')),
  symbol TEXT NOT NULL,
  quantity NUMERIC(28,12) NOT NULL DEFAULT 0,
  price NUMERIC(28,12) NOT NULL DEFAULT 0,
  cash_delta_usd NUMERIC(18,8) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_ledger_account_created_idx ON vto_ledger_entries(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vto_ledger_order_idx ON vto_ledger_entries(order_id);

CREATE TABLE IF NOT EXISTS vto_positions (
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  agent_id TEXT REFERENCES vto_agents(agent_id),
  symbol TEXT NOT NULL,
  quantity NUMERIC(28,12) NOT NULL CHECK (quantity >= 0),
  average_entry_price NUMERIC(28,12) NOT NULL CHECK (average_entry_price >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(account_id, agent_id, symbol)
);

CREATE TABLE IF NOT EXISTS vto_events (
  event_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_events_account_created_idx ON vto_events(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vto_backtest_runs (
  run_id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL,
  strategy TEXT NOT NULL,
  symbol TEXT,
  timeframe TEXT,
  parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_backtest_owner_created_idx ON vto_backtest_runs(owner_id, created_at DESC);

-- VTO 0003: transactional trading, account identity, proposal governance and broker isolation.
-- All broker/live execution remains disabled. These tables are schema groundwork until repositories are wired.

ALTER TABLE vto_positions DROP CONSTRAINT IF EXISTS vto_positions_pkey;
ALTER TABLE vto_positions ADD COLUMN IF NOT EXISTS owner_key TEXT;
UPDATE vto_positions SET owner_key = COALESCE(agent_id, 'manual') WHERE owner_key IS NULL;
ALTER TABLE vto_positions ALTER COLUMN owner_key SET NOT NULL;
ALTER TABLE vto_positions ADD CONSTRAINT vto_positions_pkey PRIMARY KEY (account_id, owner_key, symbol);

CREATE TABLE IF NOT EXISTS vto_account_balances (
  account_id TEXT PRIMARY KEY REFERENCES vto_accounts(account_id),
  starting_cash_usd NUMERIC(18,8) NOT NULL CHECK (starting_cash_usd > 0),
  cash_usd NUMERIC(18,8) NOT NULL CHECK (cash_usd >= 0),
  realized_pnl_usd NUMERIC(18,8) NOT NULL DEFAULT 0,
  fees_usd NUMERIC(18,8) NOT NULL DEFAULT 0 CHECK (fees_usd >= 0),
  orders_today INTEGER NOT NULL DEFAULT 0 CHECK (orders_today >= 0),
  version BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS filled_quantity NUMERIC(28,12) NOT NULL DEFAULT 0 CHECK (filled_quantity >= 0);
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS average_fill_price NUMERIC(28,12);
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'MARKET' CHECK (order_type IN ('MARKET','LIMIT'));
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS time_in_force TEXT NOT NULL DEFAULT 'IOC' CHECK (time_in_force IN ('IOC','GTC','FOK'));
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE vto_orders DROP CONSTRAINT IF EXISTS vto_orders_status_check;
ALTER TABLE vto_orders ADD CONSTRAINT vto_orders_status_check CHECK (status IN ('PENDING','PARTIALLY_FILLED','FILLED','CANCELLED','REJECTED'));

CREATE TABLE IF NOT EXISTS vto_order_fills (
  fill_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  order_id UUID NOT NULL REFERENCES vto_orders(order_id),
  quantity NUMERIC(28,12) NOT NULL CHECK (quantity > 0),
  price NUMERIC(28,12) NOT NULL CHECK (price > 0),
  fee_usd NUMERIC(18,8) NOT NULL DEFAULT 0 CHECK (fee_usd >= 0),
  liquidity TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (liquidity IN ('MAKER','TAKER','SIMULATED')),
  filled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_order_fills_order_idx ON vto_order_fills(order_id, filled_at);

CREATE TABLE IF NOT EXISTS vto_users (
  user_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','ADMIN','OPERATOR','RESEARCHER','VIEWER')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, email)
);
CREATE INDEX IF NOT EXISTS vto_users_account_role_idx ON vto_users(account_id, role);

CREATE TABLE IF NOT EXISTS vto_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES vto_users(user_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_sessions_user_expiry_idx ON vto_sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS vto_audit_logs (
  audit_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  actor_user_id UUID REFERENCES vto_users(user_id),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_audit_account_created_idx ON vto_audit_logs(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vto_strategy_proposals (
  proposal_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  created_by TEXT NOT NULL,
  strategy_name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  parameters JSONB NOT NULL,
  thesis TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  risk_assessment JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED','APPROVED','REJECTED','DEPLOYED','ARCHIVED')),
  reviewed_by UUID REFERENCES vto_users(user_id),
  reviewed_at TIMESTAMPTZ,
  deployment_mode TEXT NOT NULL DEFAULT 'PAPER' CHECK (deployment_mode = 'PAPER'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_strategy_proposals_account_status_idx ON vto_strategy_proposals(account_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS vto_broker_connections (
  connection_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  provider TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('MOCK','SANDBOX')),
  credentials_ref TEXT,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  live_orders_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (live_orders_enabled = FALSE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

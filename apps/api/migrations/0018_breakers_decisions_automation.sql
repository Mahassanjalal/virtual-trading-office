-- VTO 0018: persisted risk breakers and history, automation run generation,
-- agent decision traces and research evidence verification.

-- Persisted breakers. An active breaker blocks new orders and fills until an
-- operator explicitly resets it. Trip/reset actions are written to history and
-- the append-only audit log.
CREATE TABLE IF NOT EXISTS vto_account_breakers (
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  breaker TEXT NOT NULL CHECK (breaker IN ('DAILY_LOSS','DRAWDOWN','ORDER_RATE','EXECUTION_ERRORS','STALE_MARKET_DATA')),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT,
  tripped_at TIMESTAMPTZ,
  tripped_by TEXT NOT NULL DEFAULT 'RISK_ENGINE',
  reset_at TIMESTAMPTZ,
  reset_by_user_id UUID REFERENCES vto_users(user_id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, breaker)
);

CREATE TABLE IF NOT EXISTS vto_breaker_events (
  event_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  breaker TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('TRIPPED','RESET')),
  reason TEXT,
  actor_user_id UUID REFERENCES vto_users(user_id),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_breaker_events_account_idx
  ON vto_breaker_events(account_id, created_at DESC);

-- Automation stop/start generation. Every automation order carries the
-- generation it was created under; stop increments the generation in the same
-- row, so an order transaction that starts after stop commits is rejected.
CREATE TABLE IF NOT EXISTS vto_automation_state (
  account_id TEXT PRIMARY KEY REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  running BOOLEAN NOT NULL DEFAULT FALSE,
  run_generation BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Decision trace for each agent evaluation that produced a signal or a blocked
-- attempt: strategy reason, risk outcome, order link and config version.
CREATE TABLE IF NOT EXISTS vto_agent_decisions (
  decision_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  cycle_id UUID NOT NULL,
  symbol TEXT NOT NULL,
  strategy TEXT NOT NULL,
  config_version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('BUY','SELL','SKIPPED')),
  reason TEXT NOT NULL,
  risk_approved BOOLEAN,
  risk_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  order_id TEXT,
  order_status TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_agent_decisions_agent_idx
  ON vto_agent_decisions(account_id, agent_id, decided_at DESC);
CREATE INDEX IF NOT EXISTS vto_agent_decisions_account_idx
  ON vto_agent_decisions(account_id, decided_at DESC);

ALTER TABLE vto_strategy_proposals
  ADD COLUMN IF NOT EXISTS evidence_verification JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS deploy_validation JSONB;

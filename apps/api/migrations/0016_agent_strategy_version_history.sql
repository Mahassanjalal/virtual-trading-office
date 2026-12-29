CREATE TABLE IF NOT EXISTS vto_agent_strategy_versions (
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  config_version INTEGER NOT NULL CHECK (config_version >= 1),
  strategy_parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  risk_budget_usd NUMERIC(14,2) NOT NULL CHECK (risk_budget_usd > 0),
  changed_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id,agent_id,config_version)
);

INSERT INTO vto_agent_strategy_versions(account_id,agent_id,config_version,strategy_parameters,risk_budget_usd,created_at)
SELECT account_id,agent_id,strategy_config_version,strategy_parameters,risk_budget_usd,created_at
FROM vto_agents
ON CONFLICT(account_id,agent_id,config_version) DO NOTHING;

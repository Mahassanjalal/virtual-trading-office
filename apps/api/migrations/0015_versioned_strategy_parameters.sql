ALTER TABLE vto_agents ADD COLUMN IF NOT EXISTS strategy_parameters JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE vto_agents ADD COLUMN IF NOT EXISTS strategy_config_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE vto_agents ADD CONSTRAINT vto_agents_strategy_config_version_positive CHECK (strategy_config_version >= 1);

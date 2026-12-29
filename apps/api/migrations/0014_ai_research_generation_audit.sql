-- VTO 0014: auditable AI-assisted strategy research generation.
-- Store usage metadata only; raw prompts, provider credentials and evidence payloads are not persisted.
CREATE TABLE IF NOT EXISTS vto_ai_research_runs (
  run_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES vto_accounts(account_id),
  requested_by UUID NOT NULL REFERENCES vto_users(user_id),
  proposal_id UUID REFERENCES vto_strategy_proposals(proposal_id),
  provider TEXT NOT NULL CHECK (provider = 'openai-compatible'),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS','SUCCEEDED','FAILED')),
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd NUMERIC(18,8),
  error_code TEXT,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_ai_research_runs_account_created_idx
  ON vto_ai_research_runs(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vto_ai_research_runs_proposal_idx
  ON vto_ai_research_runs(proposal_id);

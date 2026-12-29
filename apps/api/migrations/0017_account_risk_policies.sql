-- VTO 0017: editable, persisted per-account paper risk policy.
-- Every order submit and fill transaction loads this row (or the domain defaults)
-- after locking the account balance row, then re-evaluates the full risk context.
CREATE TABLE IF NOT EXISTS vto_account_risk_policies (
  account_id TEXT PRIMARY KEY REFERENCES vto_accounts(account_id) ON DELETE CASCADE,
  max_order_notional_usd NUMERIC(18,8) NOT NULL DEFAULT 500 CHECK (max_order_notional_usd > 0),
  max_orders_per_day INTEGER NOT NULL DEFAULT 100 CHECK (max_orders_per_day >= 1),
  daily_loss_limit_usd NUMERIC(18,8) NOT NULL DEFAULT 500 CHECK (daily_loss_limit_usd > 0),
  max_symbol_exposure_usd NUMERIC(18,8) NOT NULL DEFAULT 2000 CHECK (max_symbol_exposure_usd > 0),
  max_portfolio_exposure_usd NUMERIC(18,8) NOT NULL DEFAULT 5000 CHECK (max_portfolio_exposure_usd > 0),
  max_agent_exposure_usd NUMERIC(18,8) NOT NULL DEFAULT 500 CHECK (max_agent_exposure_usd > 0),
  max_daily_drawdown_pct NUMERIC(8,4) NOT NULL DEFAULT 10 CHECK (max_daily_drawdown_pct > 0 AND max_daily_drawdown_pct <= 100),
  max_orders_in_window INTEGER NOT NULL DEFAULT 20 CHECK (max_orders_in_window >= 1),
  order_rate_window_ms INTEGER NOT NULL DEFAULT 300000 CHECK (order_rate_window_ms >= 1000),
  max_execution_errors_in_window INTEGER NOT NULL DEFAULT 5 CHECK (max_execution_errors_in_window >= 1),
  execution_error_window_ms INTEGER NOT NULL DEFAULT 600000 CHECK (execution_error_window_ms >= 1000),
  updated_by_user_id UUID REFERENCES vto_users(user_id),
  version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed explicit default policies for accounts that already exist. The table is
-- keyed by the account and is deleted with the account.
INSERT INTO vto_account_risk_policies(account_id)
SELECT account_id FROM vto_accounts
ON CONFLICT(account_id) DO NOTHING;

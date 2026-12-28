INSERT INTO vto_accounts(account_id, mode, currency)
VALUES ('default-paper', 'PAPER', 'USD')
ON CONFLICT (account_id) DO NOTHING;

INSERT INTO vto_account_balances(account_id, starting_cash_usd, cash_usd)
VALUES ('default-paper', 10000, 10000)
ON CONFLICT (account_id) DO NOTHING;

-- VTO 0005: preserve legacy JSONB paper account state while switching to normalized writes.
-- The owner key, rather than nullable agent_id, is the position identity.
ALTER TABLE vto_positions ALTER COLUMN agent_id DROP NOT NULL;

-- Seed agent rows before backfilling order and position foreign keys.
INSERT INTO vto_agents(agent_id, account_id, name, symbol, strategy, status, risk_budget_usd)
SELECT item->>'id', 'default-paper', item->>'name', item->>'symbol', item->>'strategy',
       COALESCE(item->>'status','PAUSED'), COALESCE((item->>'riskBudgetUsd')::numeric, 250)
FROM vto_state state_row
CROSS JOIN LATERAL jsonb_array_elements(state_row.payload) AS agent_rows(item)
WHERE state_row.state_key = 'agents.registry'
ON CONFLICT(agent_id) DO NOTHING;

-- Backfill the account's last persisted cash, fees and realized P&L, if any.
UPDATE vto_account_balances balance
SET cash_usd = COALESCE((state_row.payload->>'cash')::numeric, balance.cash_usd),
    fees_usd = COALESCE((state_row.payload->>'fees')::numeric, balance.fees_usd),
    realized_pnl_usd = COALESCE((state_row.payload->>'realizedPnl')::numeric, balance.realized_pnl_usd),
    orders_today = COALESCE((state_row.payload->>'ordersToday')::integer, balance.orders_today),
    version = balance.version + 1,
    updated_at = NOW()
FROM vto_state state_row
WHERE balance.account_id = 'default-paper'
  AND state_row.state_key = 'office.ledger';

-- Rebuild positions from the legacy key/value arrays. Existing normalized positions win.
INSERT INTO vto_positions(account_id, agent_id, owner_key, symbol, quantity, average_entry_price, updated_at)
SELECT 'default-paper',
       CASE WHEN split_part(position_item->>0, '::', 1) = 'manual' THEN NULL
            ELSE position_agent.agent_id END,
       split_part(position_item->>0, '::', 1),
       split_part(position_item->>0, '::', 2),
       (position_item->>1)::numeric,
       COALESCE((
         SELECT (average_item->>1)::numeric
         FROM jsonb_array_elements(COALESCE(state_row.payload->'averageEntry','[]'::jsonb)) AS average_rows(average_item)
         WHERE average_item->>0 = position_item->>0
         LIMIT 1
       ), 0),
       NOW()
FROM vto_state state_row
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(state_row.payload->'positions','[]'::jsonb)) AS position_rows(position_item)
LEFT JOIN vto_agents position_agent ON position_agent.agent_id = split_part(position_item->>0, '::', 1)
WHERE state_row.state_key = 'office.ledger'
  AND (position_item->>1)::numeric > 0
ON CONFLICT(account_id, owner_key, symbol) DO NOTHING;

-- Preserve historical order visibility and idempotency keys. The account balance above
-- is already the aggregate snapshot, so historical fills are recorded but not re-applied.
INSERT INTO vto_orders(
  order_id, account_id, agent_id, idempotency_key, symbol, side, quantity, limit_price,
  fill_price, fees_usd, status, mode, risk_decision, created_at, filled_quantity,
  average_fill_price, updated_at
)
SELECT (order_item->>'id')::uuid,
       'default-paper',
       CASE WHEN agent_row.agent_id IS NOT NULL THEN proposal_row.proposal->>'agentId' ELSE NULL END,
       proposal_row.proposal->>'idempotencyKey',
       proposal_row.proposal->>'symbol',
       proposal_row.proposal->>'side',
       (proposal_row.proposal->>'quantity')::numeric,
       (proposal_row.proposal->>'limitPrice')::numeric,
       NULLIF(order_item->>'fillPrice','')::numeric,
       COALESCE((order_item->>'feesUsd')::numeric,0),
       order_item->>'status',
       'PAPER',
       COALESCE(order_item->'risk','{}'::jsonb),
       COALESCE((order_item->>'createdAt')::timestamptz,NOW()),
       CASE WHEN order_item->>'status'='FILLED' THEN (proposal_row.proposal->>'quantity')::numeric ELSE 0 END,
       NULLIF(order_item->>'fillPrice','')::numeric,
       COALESCE((order_item->>'createdAt')::timestamptz,NOW())
FROM vto_state state_row
CROSS JOIN LATERAL jsonb_array_elements(state_row.payload) AS order_rows(order_item)
CROSS JOIN LATERAL (SELECT order_item->'proposal' AS proposal) proposal_row
LEFT JOIN vto_agents agent_row ON agent_row.agent_id = proposal_row.proposal->>'agentId'
WHERE state_row.state_key = 'orders.history'
  AND proposal_row.proposal->>'idempotencyKey' IS NOT NULL
ON CONFLICT(order_id) DO NOTHING;

INSERT INTO vto_order_fills(fill_id, account_id, order_id, quantity, price, fee_usd, liquidity, filled_at)
SELECT gen_random_uuid(), 'default-paper', order_row.order_id, order_row.quantity,
       order_row.fill_price, order_row.fees_usd, 'SIMULATED', order_row.created_at
FROM vto_orders order_row
WHERE order_row.account_id='default-paper'
  AND order_row.status='FILLED'
  AND order_row.fill_price IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM vto_order_fills fill_row WHERE fill_row.order_id=order_row.order_id);

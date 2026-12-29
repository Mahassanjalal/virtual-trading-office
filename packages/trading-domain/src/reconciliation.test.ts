import { describe, expect, it } from 'vitest';
import { reconcilePaperLedger, type ReconciliationSnapshot } from './reconciliation';

const balancedSnapshot: ReconciliationSnapshot = {
  startingCashUsd: 10_000,
  cashUsd: 9_899.90,
  orders: [{ id: 'order-1', quantity: 1, filledQuantity: 1, feesUsd: 0.10, status: 'FILLED' }],
  fills: [{ orderId: 'order-1', ownerKey: 'agent-1', symbol: 'BTC/USD', side: 'BUY', quantity: 1, price: 100, feeUsd: 0.10 }],
  ledgerEntries: [{ cashDeltaUsd: -100 }, { cashDeltaUsd: -0.10 }],
  positions: [{ ownerKey: 'agent-1', symbol: 'BTC/USD', quantity: 1 }],
};

describe('independent paper ledger reconciliation', () => {
  it('accepts a consistent order, fill, cash ledger and position snapshot', () => {
    const report = reconcilePaperLedger(balancedSnapshot);
    expect(report.reconciled).toBe(true);
    expect(report.issueCount).toBe(0);
    expect(report.issues).toEqual([]);
  });

  it('detects fill quantity, fee and lifecycle drift', () => {
    const report = reconcilePaperLedger({
      ...balancedSnapshot,
      orders: [{ id: 'order-1', quantity: 1, filledQuantity: 0.75, feesUsd: 0.25, status: 'FILLED' }],
    });
    expect(report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'ORDER_FILL_QUANTITY_MISMATCH', 'ORDER_FILL_FEE_MISMATCH', 'ORDER_STATUS_MISMATCH',
    ]));
  });

  it('detects cash ledger and position quantity drift', () => {
    const report = reconcilePaperLedger({
      ...balancedSnapshot,
      cashUsd: 9_900,
      positions: [{ ownerKey: 'agent-1', symbol: 'BTC/USD', quantity: 0.9 }],
    });
    expect(report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'LEDGER_CASH_MISMATCH', 'POSITION_QUANTITY_MISMATCH',
    ]));
  });

  it('fails closed when a snapshot contains NaN or Infinity', () => {
    const report = reconcilePaperLedger({ ...balancedSnapshot, cashUsd: Number.NaN });
    expect(report.reconciled).toBe(false);
    expect(report.issues[0]?.code).toBe('INVALID_FINANCIAL_VALUE');
  });

  it('does not allow a fill total to exceed the order quantity', () => {
    const report = reconcilePaperLedger({
      ...balancedSnapshot,
      fills: [{ ...balancedSnapshot.fills[0], quantity: 1.1 }],
      positions: [{ ownerKey: 'agent-1', symbol: 'BTC/USD', quantity: 1.1 }],
      ledgerEntries: [{ cashDeltaUsd: -110 }, { cashDeltaUsd: -0.10 }],
      cashUsd: 9_889.90,
    });
    expect(report.issues.map(issue => issue.code)).toContain('ORDER_FILL_QUANTITY_MISMATCH');
  });
});

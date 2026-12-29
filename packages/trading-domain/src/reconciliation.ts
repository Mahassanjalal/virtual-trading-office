export interface ReconciliationOrder {
  id: string;
  quantity: number;
  filledQuantity: number;
  feesUsd: number;
  status: 'PENDING' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'REJECTED';
}
export interface ReconciliationFill {
  orderId: string;
  ownerKey: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  feeUsd: number;
}
export interface ReconciliationLedgerEntry {
  cashDeltaUsd: number;
}
export interface ReconciliationPosition {
  ownerKey: string;
  symbol: string;
  quantity: number;
}
export interface ReconciliationSnapshot {
  startingCashUsd: number;
  cashUsd: number;
  orders: ReconciliationOrder[];
  fills: ReconciliationFill[];
  ledgerEntries: ReconciliationLedgerEntry[];
  positions: ReconciliationPosition[];
}
export interface ReconciliationIssue {
  code: 'ORDER_FILL_QUANTITY_MISMATCH' | 'ORDER_FILL_FEE_MISMATCH' | 'ORDER_STATUS_MISMATCH' | 'LEDGER_CASH_MISMATCH' | 'POSITION_QUANTITY_MISMATCH' | 'INVALID_FINANCIAL_VALUE';
  subject: string;
  expected: number | string;
  actual: number | string;
}
export interface ReconciliationReport {
  reconciled: boolean;
  checkedAt: string;
  issueCount: number;
  issues: ReconciliationIssue[];
}
const EPSILON = 0.000001;
const MONEY_EPSILON = 0.01;
function closeEnough(actual: number, expected: number, tolerance = EPSILON): boolean {
  return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= tolerance;
}
/** Independent, read-only consistency check. It never repairs or mutates trading records. */
export function reconcilePaperLedger(snapshot: ReconciliationSnapshot): ReconciliationReport {
  const issues: ReconciliationIssue[] = [];
  const values = [snapshot.startingCashUsd, snapshot.cashUsd,
    ...snapshot.orders.flatMap(order => [order.quantity, order.filledQuantity, order.feesUsd]),
    ...snapshot.fills.flatMap(fill => [fill.quantity, fill.price, fill.feeUsd]),
    ...snapshot.ledgerEntries.map(entry => entry.cashDeltaUsd),
    ...snapshot.positions.map(position => position.quantity)];
  if (values.some(value => !Number.isFinite(value))) {
    issues.push({ code: 'INVALID_FINANCIAL_VALUE', subject: 'account-snapshot', expected: 'all finite numbers', actual: 'NaN or Infinity present' });
    return { reconciled: false, checkedAt: new Date().toISOString(), issueCount: issues.length, issues };
  }
  const fillTotals = new Map<string, { quantity: number; fees: number }>();
  for (const fill of snapshot.fills) {
    const current = fillTotals.get(fill.orderId) ?? { quantity: 0, fees: 0 };
    current.quantity += fill.quantity;
    current.fees += fill.feeUsd;
    fillTotals.set(fill.orderId, current);
  }
  for (const order of snapshot.orders) {
    const total = fillTotals.get(order.id) ?? { quantity: 0, fees: 0 };
    if (total.quantity - order.filledQuantity > EPSILON || !closeEnough(total.quantity, order.filledQuantity)) {
      issues.push({ code: 'ORDER_FILL_QUANTITY_MISMATCH', subject: order.id, expected: total.quantity, actual: order.filledQuantity });
    }
    if (!closeEnough(total.fees, order.feesUsd, MONEY_EPSILON)) {
      issues.push({ code: 'ORDER_FILL_FEE_MISMATCH', subject: order.id, expected: total.fees, actual: order.feesUsd });
    }
    const shouldBeFilled = closeEnough(order.filledQuantity, order.quantity);
    if ((order.status === 'FILLED') !== shouldBeFilled && order.status !== 'CANCELLED' && order.status !== 'REJECTED') {
      issues.push({ code: 'ORDER_STATUS_MISMATCH', subject: order.id, expected: shouldBeFilled ? 'FILLED' : 'PENDING/PARTIALLY_FILLED', actual: order.status });
    }
  }
  const ledgerCash = snapshot.startingCashUsd + snapshot.ledgerEntries.reduce((sum, entry) => sum + entry.cashDeltaUsd, 0);
  if (!closeEnough(ledgerCash, snapshot.cashUsd, MONEY_EPSILON)) {
    issues.push({ code: 'LEDGER_CASH_MISMATCH', subject: 'account-cash', expected: ledgerCash, actual: snapshot.cashUsd });
  }
  const expectedPositions = new Map<string, number>();
  for (const fill of snapshot.fills) {
    const key = `${fill.ownerKey}::${fill.symbol}`;
    expectedPositions.set(key, (expectedPositions.get(key) ?? 0) + (fill.side === 'BUY' ? fill.quantity : -fill.quantity));
  }
  const actualPositions = new Map(snapshot.positions.map(position => [`${position.ownerKey}::${position.symbol}`, position.quantity]));
  const keys = new Set([...expectedPositions.keys(), ...actualPositions.keys()]);
  for (const key of keys) {
    const expected = expectedPositions.get(key) ?? 0;
    const actual = actualPositions.get(key) ?? 0;
    if (!closeEnough(expected, actual)) {
      issues.push({ code: 'POSITION_QUANTITY_MISMATCH', subject: key, expected, actual });
    }
  }
  return { reconciled: issues.length === 0, checkedAt: new Date().toISOString(), issueCount: issues.length, issues };
}

import { describe, expect, it } from 'vitest';
import { PAPER_BOOK, planPaperBookFill } from './order-book';

describe('simulated paper order book', () => {
  it('fills a small marketable order partially at the top of the book in one cycle', () => {
    const plan = planPaperBookFill({ side: 'BUY', remainingQuantity: 1, limitPrice: 100, marketPrice: 100 });
    expect(plan.fillQuantity).toBeCloseTo(PAPER_BOOK.participationPct, 6);
    expect(plan.averagePrice).toBeCloseTo(100, 6);
    expect(plan.blockedByLimit).toBe(false);
    expect(plan.levels).toHaveLength(1);
  });

  it('partially fills a large order and spreads it across price levels within the limit', () => {
    const plan = planPaperBookFill({ side: 'BUY', remainingQuantity: 10, limitPrice: 101, marketPrice: 100 });
    expect(plan.fillQuantity).toBeLessThan(10);
    expect(plan.fillQuantity).toBeGreaterThan(0);
    expect(plan.levels.length).toBeGreaterThan(1);
    expect(plan.averagePrice!).toBeGreaterThan(100);
    expect(plan.averagePrice!).toBeLessThanOrEqual(101);
    for (const level of plan.levels) expect(level.price).toBeLessThanOrEqual(101);
  });

  it('walks down the bid ladder for sells and stops at the limit price', () => {
    const aggressive = planPaperBookFill({ side: 'SELL', remainingQuantity: 10, limitPrice: 96, marketPrice: 100 });
    expect(aggressive.averagePrice!).toBeLessThan(100);
    expect(aggressive.averagePrice!).toBeGreaterThanOrEqual(96);

    const passive = planPaperBookFill({ side: 'SELL', remainingQuantity: 10, limitPrice: 100.5, marketPrice: 100 });
    expect(passive.fillQuantity).toBe(0);
    expect(passive.blockedByLimit).toBe(true);
  });

  it('never exceeds the remaining quantity or the per-cycle participation share', () => {
    const plan = planPaperBookFill({ side: 'BUY', remainingQuantity: 0.0002, limitPrice: 100_000, marketPrice: 100_000 });
    expect(plan.fillQuantity).toBeLessThanOrEqual(0.0002);
    expect(plan.fillQuantity).toBeGreaterThan(0);
    const budgetPlan = planPaperBookFill({ side: 'BUY', remainingQuantity: 100, limitPrice: 101, marketPrice: 100 });
    expect(budgetPlan.fillQuantity).toBeLessThanOrEqual(100 * PAPER_BOOK.participationPct + 1e-6);
    expect(budgetPlan.notionalUsd).toBeLessThanOrEqual(100 * PAPER_BOOK.participationPct * 101 + 1);
    // A large order fills no more than the summed ladder depth in one cycle.
    expect(budgetPlan.fillQuantity).toBeLessThan(100);
  });

  it('sweeps the whole remainder once the per-cycle slice falls below the minimum fill', () => {
    const plan = planPaperBookFill({ side: 'BUY', remainingQuantity: 0.0003, limitPrice: 100, marketPrice: 100 });
    expect(plan.fillQuantity).toBeCloseTo(0.0003, 9);
    expect(plan.notionalUsd).toBeCloseTo(0.03, 6);
    expect(plan.averagePrice).toBeCloseTo(100, 6);
  });

  it('rejects a limit below the best ask on the buy side', () => {
    const plan = planPaperBookFill({ side: 'BUY', remainingQuantity: 1, limitPrice: 99, marketPrice: 100 });
    expect(plan.fillQuantity).toBe(0);
    expect(plan.blockedByLimit).toBe(true);
  });

  it('handles invalid book inputs without filling', () => {
    expect(planPaperBookFill({ side: 'BUY', remainingQuantity: 1, limitPrice: 100, marketPrice: 0 }).fillQuantity).toBe(0);
    expect(planPaperBookFill({ side: 'BUY', remainingQuantity: 0, limitPrice: 100, marketPrice: 100 }).fillQuantity).toBe(0);
  });
});

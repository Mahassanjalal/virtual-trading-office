/**
 * Deterministic simulated order book for resting paper orders.
 * This is a synthetic ladder, not exchange depth: each side has a fixed
 * notional depth per price level that decays with distance from the top, and
 * the paper matcher may fill at most a share of the remaining order per
 * automation cycle. Larger orders therefore fill partially across cycles and
 * walk the ladder when a marketable limit sweeps several levels. Queue
 * priority and real latency are still simplified.
 */
export interface PaperBookLevel { price: number; depthUsd: number; }
export interface PaperBookFillLevel { price: number; quantity: number; }
export interface PaperBookFillPlan {
  fillQuantity: number;
  averagePrice: number | null;
  notionalUsd: number;
  levels: PaperBookFillLevel[];
  blockedByLimit: boolean;
  book: PaperBookLevel[];
}

export const PAPER_BOOK = {
  levels: 5,
  tickBps: 5,
  topDepthUsd: 40,
  depthDecay: 0.65,
  /** Maximum share of the remaining order quantity executable in one cycle. */
  participationPct: 0.25,
  minFillNotionalUsd: 1,
} as const;

function roundQty(value: number): number {
  return Math.floor(value * 1_000_000 + 1e-9) / 1_000_000;
}

export function buildPaperBook(side: 'BUY' | 'SELL', marketPrice: number): PaperBookLevel[] {
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) return [];
  const sign = side === 'BUY' ? 1 : -1;
  return Array.from({ length: PAPER_BOOK.levels }, (_, index) => ({
    price: marketPrice * (1 + sign * (PAPER_BOOK.tickBps * index) / 10_000),
    depthUsd: PAPER_BOOK.topDepthUsd * Math.pow(PAPER_BOOK.depthDecay, index),
  }));
}

export function planPaperBookFill(input: {
  side: 'BUY' | 'SELL';
  remainingQuantity: number;
  limitPrice: number;
  marketPrice: number;
  /** Share of the remaining order quantity executable in one cycle. */
  participationPct?: number;
}): PaperBookFillPlan {
  const { side, remainingQuantity, limitPrice, marketPrice } = input;
  const book = buildPaperBook(side, marketPrice);
  const participation = input.participationPct ?? PAPER_BOOK.participationPct;
  const empty: PaperBookFillPlan = {
    fillQuantity: 0, averagePrice: null, notionalUsd: 0, levels: [], blockedByLimit: false, book,
  };
  if (book.length === 0 || !(remainingQuantity > 0) || !Number.isFinite(remainingQuantity)
    || !(limitPrice > 0) || !(participation > 0)) return empty;

  let budgetUsd = remainingQuantity * book[0].price * participation;
  // Dust sweep: when the per-cycle slice would be below the minimum fill, take
  // the whole remainder (still limited by the ladder and the limit price) so
  // an order does not stay partially filled forever with an unfillable stub.
  const dustSweep = budgetUsd < PAPER_BOOK.minFillNotionalUsd;
  if (dustSweep) budgetUsd = remainingQuantity * book[0].price * PAPER_BOOK.levels;
  let quantityLeft = remainingQuantity;
  let filledNotional = 0;
  let filledQuantity = 0;
  let blockedByLimit = false;
  const levels: PaperBookFillLevel[] = [];

  for (const level of book) {
    if (budgetUsd <= 1e-9 || quantityLeft <= 1e-12) break;
    const acceptable = side === 'BUY' ? level.price <= limitPrice + 1e-9 : level.price >= limitPrice - 1e-9;
    if (!acceptable) { blockedByLimit = true; continue; }
    const takeUsd = Math.min(budgetUsd, level.depthUsd);
    const quantity = roundQty(Math.min(quantityLeft, takeUsd / level.price));
    if (quantity <= 0) continue;
    const notional = quantity * level.price;
    levels.push({ price: level.price, quantity });
    filledQuantity += quantity;
    filledNotional += notional;
    quantityLeft -= quantity;
    budgetUsd -= notional;
  }

  const averagePrice = filledQuantity > 0 ? filledNotional / filledQuantity : null;
  const notionalUsd = filledNotional;
  if (!dustSweep && filledQuantity > 0 && notionalUsd < PAPER_BOOK.minFillNotionalUsd) {
    return { ...empty, blockedByLimit };
  }
  return {
    fillQuantity: roundQty(filledQuantity), averagePrice, notionalUsd,
    levels, blockedByLimit, book,
  };
}

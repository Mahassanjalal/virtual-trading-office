import type { OrderProposal } from '@vto/contracts';
import { calculateOrderNotional, PAPER_FEE_RATE } from '@vto/trading-domain';

export interface SimulatedPaperFill {
  mode: 'PAPER';
  provider: 'INTERNAL_SIMULATOR';
  simulated: true;
  fillPrice: number;
  notionalUsd: number;
  feeUsd: number;
}

/**
 * Broker-independent paper execution only. This adapter has no network client,
 * credentials, broker SDK, or external order-submission capability.
 */
export function simulatePaperExecution(proposal: OrderProposal): SimulatedPaperFill {
  if (process.env.LIVE_TRADING_ENABLED === 'true') {
    throw new Error('Live execution is not implemented or supported by this application.');
  }
  const spreadRate = 4 / 10_000;
  const adverseSlippageRate = 2 / 10_000;
  const executionRate = spreadRate / 2 + adverseSlippageRate;
  const fillPrice = proposal.limitPrice * (proposal.side === 'BUY' ? 1 + executionRate : 1 - executionRate);
  const notionalUsd = calculateOrderNotional(proposal.quantity, fillPrice);
  const feeUsd = Math.round(notionalUsd * PAPER_FEE_RATE * 100) / 100;
  return {
    mode: 'PAPER',
    provider: 'INTERNAL_SIMULATOR',
    simulated: true,
    fillPrice,
    notionalUsd,
    feeUsd,
  };
}

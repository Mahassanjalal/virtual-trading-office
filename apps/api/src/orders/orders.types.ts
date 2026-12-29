import type { AutomationToken } from './locked-risk';

/** Extra, optional context passed by the order controller or the automation runner. */
export interface OrderDecisionMeta {
  /** Authenticated member submitting the order. Re-checked inside the locked transaction. */
  actorUserId?: string;
  /** Run generation of the automation cycle that created the order. */
  automation?: AutomationToken;
}

// Ranking logic for the Overview "decision-first" band.
//
// Turns the heterogeneous things a property manager must act on (overdue arrears,
// broken promises, receipts breaching SLA, imminent renewals) into one ranked
// "do-next" list. Pure and deterministic so the ranking is unit-tested; the React
// layer only builds the inputs and renders the output.

export type PriorityActionKind =
  | 'overdue-arrears'
  | 'breached-promise'
  | 'sla-receipt'
  | 'renewal-due';

export type RecommendedAction =
  | 'message'
  | 'record-payment'
  | 'issue-receipt'
  | 'review-renewal';

export interface PriorityAction {
  id: string;
  kind: PriorityActionKind;
  tenantId?: string;
  unitId?: string;
  unitCode?: string;
  badgeLabel?: string;
  /** Naira at stake for this item (outstanding, shortfall, receipt amount, or expected rent). */
  amount: number;
  /** Urgency in days: days overdue, days over SLA, or days until a renewal is due. */
  ageDays: number;
  title: string;
  subtitle: string;
  recommendedAction: RecommendedAction;
}

// Why these weights: a receipt we promised (SLA) and an explicitly broken promise
// are reputationally worse than generic arrears of the same size/age; an upcoming
// renewal is important but not yet a failure. Tunable in one place.
const KIND_WEIGHT: Record<PriorityActionKind, number> = {
  'sla-receipt': 1.25,
  'breached-promise': 1.2,
  'overdue-arrears': 1.0,
  'renewal-due': 0.6,
};

/**
 * Score = (log-scaled ₦ at risk) × (age factor) × (kind weight).
 * Log scaling stops one very large debt from permanently dominating the list over
 * many smaller-but-older or reputationally-worse items.
 */
export function scorePriorityAction(
  a: Pick<PriorityAction, 'kind' | 'amount' | 'ageDays'>
): number {
  const amount = Math.max(0, a.amount);
  const age = Math.max(0, a.ageDays);
  const amountFactor = Math.log10(amount + 10); // amount=0 -> 1
  const ageFactor = 1 + age / 30; // +1 "month" of age ~ doubles urgency
  return amountFactor * ageFactor * KIND_WEIGHT[a.kind];
}

/** Ranks actions most-urgent-first and caps the list. Ties break on raw ₦. */
export function rankPriorityActions(actions: PriorityAction[], limit = 6): PriorityAction[] {
  return actions
    .map((a) => ({ a, s: scorePriorityAction(a) }))
    .sort((x, y) => y.s - x.s || y.a.amount - x.a.amount)
    .slice(0, Math.max(0, limit))
    .map((x) => x.a);
}

export const OVERVIEW_PRIORITY_DISMISSED_KEY = 'propledger_overview_priority_dismissed_v1';
export const VIEWER_PRIORITY_DISMISSED_KEY = 'propledger_viewer_priority_dismissed_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readPriorityDismissed(storage: StorageLike | undefined, key: string): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export function writePriorityDismissed(
  storage: StorageLike | undefined,
  key: string,
  dismissed: boolean
): void {
  if (!storage) return;
  try {
    if (dismissed) {
      storage.setItem(key, 'true');
    } else {
      storage.removeItem(key);
    }
  } catch {
    // ignore storage quota/privacy mode errors
  }
}


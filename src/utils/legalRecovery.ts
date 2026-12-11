// Recovery-readiness staging for the Lawyer lens of the viewer Overview.
//
// A property lawyer in Nigeria cares less about collection-rate charts and more
// about *which arrears are ripe for recovery action, and what the next step is*.
// This maps each overdue tenant to a stage and a plain-language next step.
//
// IMPORTANT: statutory notice periods depend on the tenancy terms and the state
// (e.g. under the Lagos Tenancy Law 2011 a yearly tenancy needs ~6 months' notice
// to quit, then a 7-day notice of intention to apply to court). The thresholds here
// drive *prioritisation and prompts only* — they are operational guidance, not legal
// advice, and the panel says so. Staging keys off the workspace's own configurable
// arrears thresholds so it follows the manager's policy, not hard-coded law.

export type RecoveryStage = 'Monitor' | 'Demand' | 'Notice Due' | 'Escalate';

export interface RecoveryThresholds {
  /** Days overdue at which a formal demand is warranted. */
  demandDays: number;
  /** Days overdue at which a statutory quit notice should be prepared. */
  noticeDays: number;
  /** Days overdue at which the matter is ready to escalate toward court. */
  escalateDays: number;
}

export interface RecoveryMatterInput {
  tenantId: string;
  tenantName: string;
  unitCode: string;
  overdueAmount: number;
  totalOwed: number;
  maxDaysPastDue: number;
  isOverdue: boolean;
}

export interface RecoveryMatter extends RecoveryMatterInput {
  monthsOverdue: number;
  stage: RecoveryStage;
  recommendation: string;
}

const STAGE_ORDER: Record<RecoveryStage, number> = {
  Escalate: 3,
  'Notice Due': 2,
  Demand: 1,
  Monitor: 0,
};

const STAGE_RECOMMENDATION: Record<RecoveryStage, string> = {
  Monitor: 'Keep under watch; follow up on payment commitment.',
  Demand: 'Issue a formal letter of demand for the outstanding balance.',
  'Notice Due': 'Prepare and serve the statutory quit/recovery notice per the tenancy terms.',
  Escalate:
    'Notice period likely elapsed — prepare the 7-day notice of intention to apply to court and brief for filing.',
};

/**
 * Derives recovery thresholds from the workspace's configurable arrears policy.
 * Falls back to sensible defaults when settings are missing/zero. `escalateDays`
 * reflects that a yearly tenancy's notice window is long (≈ chronic + ~180 days),
 * so "ready to escalate" is deliberately conservative.
 */
export function deriveRecoveryThresholds(settings: {
  gracePeriodDays?: number;
  persistentArrearsDays?: number;
  chronicDelinquencyDays?: number;
}): RecoveryThresholds {
  const grace = settings.gracePeriodDays && settings.gracePeriodDays > 0 ? settings.gracePeriodDays : 7;
  const demandDays =
    settings.persistentArrearsDays && settings.persistentArrearsDays > 0
      ? settings.persistentArrearsDays
      : Math.max(grace + 7, 30);
  const noticeDays =
    settings.chronicDelinquencyDays && settings.chronicDelinquencyDays > 0
      ? settings.chronicDelinquencyDays
      : Math.max(demandDays + 30, 90);
  const escalateDays = noticeDays + 180;
  return { demandDays, noticeDays, escalateDays };
}

export function classifyRecoveryStage(
  daysPastDue: number,
  t: RecoveryThresholds
): RecoveryStage {
  if (daysPastDue >= t.escalateDays) return 'Escalate';
  if (daysPastDue >= t.noticeDays) return 'Notice Due';
  if (daysPastDue >= t.demandDays) return 'Demand';
  return 'Monitor';
}

/**
 * Builds the ranked recovery list from overdue arrears rows. Only genuinely overdue
 * matters are included. Sorted by stage (most advanced first), then ₦ overdue.
 */
export function buildRecoveryMatters(
  rows: RecoveryMatterInput[],
  thresholds: RecoveryThresholds
): RecoveryMatter[] {
  return rows
    .filter((r) => r.isOverdue && r.overdueAmount > 0)
    .map((r) => {
      const stage = classifyRecoveryStage(r.maxDaysPastDue, thresholds);
      return {
        ...r,
        monthsOverdue: Math.floor(r.maxDaysPastDue / 30),
        stage,
        recommendation: STAGE_RECOMMENDATION[stage],
      };
    })
    .sort(
      (a, b) =>
        STAGE_ORDER[b.stage] - STAGE_ORDER[a.stage] ||
        b.overdueAmount - a.overdueAmount ||
        b.maxDaysPastDue - a.maxDaysPastDue
    );
}

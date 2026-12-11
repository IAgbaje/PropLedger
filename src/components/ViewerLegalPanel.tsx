import React, { useMemo } from 'react';
import { Scale, ShieldAlert } from 'lucide-react';
import { formatNaira } from '../utils/format';
import {
  buildRecoveryMatters,
  deriveRecoveryThresholds,
  type RecoveryMatter,
  type RecoveryStage,
} from '../utils/legalRecovery';
import type { ViewerPortfolioSummary } from '../utils/viewerSummary';

interface Props {
  summary: ViewerPortfolioSummary;
  settings: {
    gracePeriodDays?: number;
    persistentArrearsDays?: number;
    chronicDelinquencyDays?: number;
  };
}

const STAGE_TONE: Record<RecoveryStage, { bg: string; ink: string }> = {
  Escalate: { bg: 'var(--status-danger-bg)', ink: 'var(--status-danger-ink)' },
  'Notice Due': { bg: 'var(--status-warning-bg)', ink: 'var(--status-warning-ink)' },
  Demand: { bg: 'var(--status-neutral-bg)', ink: 'var(--status-neutral-ink)' },
  Monitor: { bg: 'var(--status-neutral-bg)', ink: 'var(--status-neutral-ink)' },
};

/**
 * Lawyer / recovery lens for the read-only viewer Overview. Built entirely from
 * viewer-readable arrears data (no owner financials), it ranks overdue matters by
 * recovery readiness and states the next operational step. Prioritisation only —
 * not legal advice; actual notice periods depend on the tenancy terms and state.
 */
export function ViewerLegalPanel({ summary, settings }: Props) {
  const thresholds = useMemo(() => deriveRecoveryThresholds(settings), [settings]);
  const matters = useMemo(
    () =>
      buildRecoveryMatters(
        summary.arrears.map((r) => ({
          tenantId: r.tenantId,
          tenantName: r.tenantDisplayName,
          unitCode: r.unitCode,
          overdueAmount: r.overdueAmount,
          totalOwed: r.totalOwed,
          maxDaysPastDue: r.maxDaysPastDue,
          isOverdue: r.isOverdue,
        })),
        thresholds
      ),
    [summary.arrears, thresholds]
  );

  const counts = useMemo(() => {
    const c: Record<RecoveryStage, number> = {
      Escalate: 0,
      'Notice Due': 0,
      Demand: 0,
      Monitor: 0,
    };
    for (const m of matters) c[m.stage] += 1;
    return c;
  }, [matters]);

  const totalOverdue = matters.reduce((s, m) => s + m.overdueAmount, 0);

  const chip = (label: string, value: string, stage?: RecoveryStage) => {
    const tone = stage ? STAGE_TONE[stage] : { bg: 'var(--bg-surface-secondary)', ink: 'var(--ink-primary)' };
    return (
      <div
        className="rounded-xl px-3.5 py-2 min-h-[52px] border"
        style={{ backgroundColor: tone.bg, borderColor: 'var(--border-subtle)' }}
      >
        <span className="hig-caption block">{label}</span>
        <span className="font-mono-nums font-semibold text-[15px]" style={{ color: tone.ink }}>
          {value}
        </span>
      </div>
    );
  };

  return (
    <section aria-label="Legal and recovery overview" className="hig-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Scale className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
        <h2 className="hig-headline">Recovery readiness</h2>
      </div>

      <div className="flex flex-wrap gap-2.5">
        {chip('Total overdue', formatNaira(totalOverdue))}
        {chip('Ready to escalate', String(counts.Escalate), 'Escalate')}
        {chip('Notice due', String(counts['Notice Due']), 'Notice Due')}
        {chip('Demand stage', String(counts.Demand), 'Demand')}
      </div>

      {matters.length === 0 ? (
        <p className="hig-footnote text-[var(--ink-secondary)]">
          No overdue matters require recovery action right now.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="hig-caption border-b border-[var(--border-hairline)]">
                <th className="py-2.5 px-3">Tenant</th>
                <th className="py-2.5 px-3">Unit</th>
                <th className="py-2.5 px-3 text-right">Overdue</th>
                <th className="py-2.5 px-3 text-right">Months</th>
                <th className="py-2.5 px-3">Stage</th>
                <th className="py-2.5 px-3">Recommended next step</th>
              </tr>
            </thead>
            <tbody>
              {matters.map((m: RecoveryMatter) => (
                <tr key={m.tenantId} className="border-b border-[var(--border-hairline)] align-top">
                  <td className="py-2.5 px-3 font-medium text-[var(--ink-primary)]">{m.tenantName}</td>
                  <td className="py-2.5 px-3 text-[var(--ink-secondary)]">{m.unitCode}</td>
                  <td className="py-2.5 px-3 text-right font-mono-nums">{formatNaira(m.overdueAmount)}</td>
                  <td className="py-2.5 px-3 text-right font-mono-nums">{m.monthsOverdue}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold"
                      style={{ backgroundColor: STAGE_TONE[m.stage].bg, color: STAGE_TONE[m.stage].ink }}
                    >
                      {m.stage}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[var(--ink-secondary)]">{m.recommendation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="hig-caption flex items-start gap-1.5 text-[var(--ink-secondary)]">
        <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Prioritisation guidance only, based on the workspace’s arrears thresholds — not legal
          advice. Statutory notice periods depend on the tenancy terms and applicable state law
          (e.g. a yearly tenancy under the Lagos Tenancy Law 2011 typically needs ~6 months’ notice
          to quit, then a 7-day notice of intention to apply to court). Confirm each matter before
          acting.
        </span>
      </p>
    </section>
  );
}

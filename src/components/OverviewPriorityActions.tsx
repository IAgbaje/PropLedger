import React from 'react';
import { ArrowUpRight, CalendarClock, FileText, HandCoins, MessageSquare } from 'lucide-react';
import type { PriorityAction, RecommendedAction } from '../utils/overviewPriority';

export type DecisionChipTone = 'danger' | 'warning' | 'neutral' | 'success';

export interface DecisionChip {
  id: string;
  label: string;
  value: string;
  tone: DecisionChipTone;
  onClick?: () => void;
}

interface Props {
  /** Heading for the band. */
  title?: string;
  /** Short strip of outcome numbers that frame the decisions. */
  chips: DecisionChip[];
  /** Ranked "do-next" list (already capped by the caller). */
  actions: PriorityAction[];
  /** Fired when the user taps an action's primary CTA. Omit for a read-only band. */
  onAction?: (action: PriorityAction) => void;
  /** Read-only mode (e.g. a co-manager) hides CTAs and shows the recommendation as text. */
  readOnly?: boolean;
  /** Message shown when there is nothing to act on. */
  emptyMessage?: string;
}

const TONE_INK: Record<DecisionChipTone, string> = {
  danger: 'var(--status-danger-ink)',
  warning: 'var(--status-warning-ink)',
  success: 'var(--status-success-ink)',
  neutral: 'var(--ink-primary)',
};

const ACTION_META: Record<
  RecommendedAction,
  { label: string; Icon: typeof MessageSquare }
> = {
  message: { label: 'Message', Icon: MessageSquare },
  'record-payment': { label: 'Record payment', Icon: HandCoins },
  'issue-receipt': { label: 'Go to receipts', Icon: FileText },
  'review-renewal': { label: 'Review renewal', Icon: CalendarClock },
};

/**
 * The "decision-first" band for an Overview: a strip of outcome numbers plus a
 * ranked list of the most urgent things to act on next, each with a one-tap action.
 * Presentational only — ranking lives in utils/overviewPriority.
 */
export function OverviewPriorityActions({
  title = 'Priority actions',
  chips,
  actions,
  onAction,
  readOnly = false,
  emptyMessage = 'Nothing needs action right now — you’re current.',
}: Props) {
  return (
    <section aria-label={title} className="hig-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="hig-headline">{title}</h2>
      </div>

      {/* Decision chips */}
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {chips.map((chip) => {
            const body = (
              <>
                <span className="hig-caption block">{chip.label}</span>
                <span
                  className="font-mono-nums font-semibold text-[15px]"
                  style={{ color: TONE_INK[chip.tone] }}
                >
                  {chip.value}
                </span>
              </>
            );
            const chipClass =
              'rounded-xl px-3.5 py-2 min-h-[52px] text-left bg-[var(--bg-surface-secondary)] border border-[var(--border-subtle)]';
            return chip.onClick ? (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onClick}
                className={`${chipClass} hover:border-[var(--accent)] transition-colors`}
              >
                {body}
              </button>
            ) : (
              <div key={chip.id} className={chipClass}>
                {body}
              </div>
            );
          })}
        </div>
      )}

      {/* Ranked do-next list */}
      {actions.length === 0 ? (
        <p className="hig-footnote text-[var(--ink-secondary)]">{emptyMessage}</p>
      ) : (
        <ul className="divide-y divide-[var(--border-hairline)]">
          {actions.map((a) => {
            const meta = ACTION_META[a.recommendedAction];
            const Icon = meta.Icon;
            return (
              <li
                key={a.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="hig-subhead font-medium truncate">{a.title}</p>
                  <p className="hig-caption text-[var(--ink-secondary)] truncate">{a.subtitle}</p>
                </div>
                {readOnly ? (
                  <span className="hig-caption text-[var(--ink-secondary)] whitespace-nowrap">
                    {meta.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAction?.(a)}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 min-h-[40px] text-[13px] font-semibold text-white hover:opacity-90 transition-opacity"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{meta.label}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

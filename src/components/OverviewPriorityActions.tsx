import React, { useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  FileText,
  HandCoins,
  MessageSquare,
  X,
} from 'lucide-react';
import { formatNaira } from '../utils/format';
import type {
  PriorityAction,
  PriorityActionKind,
  RecommendedAction,
} from '../utils/overviewPriority';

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
  /** Optional concise explanatory subtitle. */
  subtitle?: string;
  /** Short strip of outcome numbers that frame the decisions. */
  chips: DecisionChip[];
  /** Ranked "do-next" list (already capped by the caller). */
  actions: PriorityAction[];
  /** Default number of rows shown before expanding. */
  initialVisibleCount?: number;
  /** Fired when the user taps an action's primary CTA. Omit for a read-only band. */
  onAction?: (action: PriorityAction) => void;
  /** Read-only mode (e.g. a co-manager) hides CTAs and shows the recommendation as text. */
  readOnly?: boolean;
  /** Message shown when there is nothing to act on. */
  emptyMessage?: string;
  /** Optional handler to dismiss/close this card from the overview page. */
  onDismiss?: () => void;
}

const TONE_INK: Record<DecisionChipTone, string> = {
  danger: 'var(--status-danger-ink)',
  warning: 'var(--status-warning-ink)',
  success: 'var(--status-success-ink)',
  neutral: 'var(--ink-primary)',
};

const TONE_BG: Record<DecisionChipTone, string> = {
  danger: 'var(--status-danger-bg)',
  warning: 'var(--status-warning-bg)',
  success: 'var(--status-success-bg)',
  neutral: 'var(--status-neutral-bg)',
};

const KIND_META: Record<
  PriorityActionKind,
  { defaultBadge: string; tone: DecisionChipTone }
> = {
  'overdue-arrears': { defaultBadge: 'Overdue', tone: 'danger' },
  'breached-promise': { defaultBadge: 'Broken Promise', tone: 'warning' },
  'sla-receipt': { defaultBadge: 'Receipt SLA', tone: 'danger' },
  'renewal-due': { defaultBadge: 'Renewal Soon', tone: 'neutral' },
};

const ACTION_META: Record<
  RecommendedAction,
  { label: string; Icon: typeof MessageSquare }
> = {
  message: { label: 'Message', Icon: MessageSquare },
  'record-payment': { label: 'Record payment', Icon: HandCoins },
  'issue-receipt': { label: 'Receipts', Icon: FileText },
  'review-renewal': { label: 'Review', Icon: CalendarClock },
};

/**
 * Compact, scannable Focus & Priority Actions band.
 * Sits beneath the primary KPI grid so portfolio totals anchor first paint,
 * aligns signals across an even 4-column summary strip, caps rows cleanly,
 * and can be dismissed/restored anytime.
 */
export function OverviewPriorityActions({
  title = 'Priority actions',
  subtitle = 'Top items ranked by amount at risk and days past due',
  chips,
  actions,
  initialVisibleCount = 3,
  onAction,
  readOnly = false,
  emptyMessage = 'Nothing needs action right now — you’re current.',
  onDismiss,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  const visibleActions =
    expanded || actions.length <= initialVisibleCount
      ? actions
      : actions.slice(0, initialVisibleCount);
  const hiddenCount = Math.max(0, actions.length - visibleActions.length);

  return (
    <section aria-label={title} className="hig-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="hig-headline">{title}</h2>
            {actions.length > 0 && (
              <span
                className="px-2 py-0.5 rounded-md text-[0.75rem] font-mono-nums font-semibold"
                style={{
                  backgroundColor: 'var(--bg-surface-secondary)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {actions.length}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="hig-caption text-[var(--ink-secondary)] mt-0.5">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {actions.length > initialVisibleCount && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 min-h-[34px] text-[12px] font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-surface-secondary)] transition-colors"
            >
              <span>{expanded ? 'Show fewer' : `Show all ${actions.length}`}</span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label={`Dismiss ${title}`}
              title={`Close ${title}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 min-h-[34px] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface-secondary)] border border-[var(--border-subtle)] transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dismiss</span>
            </button>
          )}
        </div>
      </div>

      {/* Even 4-column summary strip */}
      {chips.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {chips.map((chip) => {
            const body = (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="hig-caption block truncate">{chip.label}</span>
                  <span
                    className="font-mono-nums font-semibold text-[15px] mt-0.5 block"
                    style={{ color: TONE_INK[chip.tone] }}
                  >
                    {chip.value}
                  </span>
                </div>
                {chip.onClick && (
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-[var(--ink-tertiary)] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
            );
            const chipClass =
              'w-full rounded-xl px-3.5 py-2.5 text-left bg-[var(--bg-surface-secondary)] border border-[var(--border-subtle)]';
            return chip.onClick ? (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onClick}
                className={`${chipClass} hover:border-[var(--accent)] hover:bg-[var(--bg-hover)] transition-colors`}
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
        <div className="space-y-2">
          <ul className="divide-y divide-[var(--border-hairline)]">
            {visibleActions.map((a) => {
              const meta = ACTION_META[a.recommendedAction];
              const kindMeta = KIND_META[a.kind];
              const Icon = meta.Icon;
              const badge = a.badgeLabel || kindMeta.defaultBadge;

              return (
                <li
                  key={a.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0"
                        style={{
                          backgroundColor: TONE_BG[kindMeta.tone],
                          color: TONE_INK[kindMeta.tone],
                        }}
                      >
                        {badge}
                      </span>
                      <span className="text-[0.875rem] font-semibold text-[var(--ink-primary)] truncate">
                        {a.title}
                      </span>
                      {a.unitCode && (
                        <span className="text-[0.75rem] font-mono-nums text-[var(--ink-tertiary)] shrink-0">
                          · {a.unitCode}
                        </span>
                      )}
                    </div>
                    <p className="hig-caption text-[var(--ink-secondary)] truncate">{a.subtitle}</p>
                  </div>

                  {(a.amount > 0 || !readOnly) && (
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      {a.amount > 0 && (
                        <span className="font-mono-nums font-semibold text-[0.875rem] text-[var(--ink-primary)] whitespace-nowrap">
                          {formatNaira(a.amount)}
                        </span>
                      )}
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => onAction?.(a)}
                          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 min-h-[36px] text-[13px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-ink)] hover:bg-[var(--bg-surface-secondary)] transition-colors"
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{meta.label}</span>
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {!expanded && hiddenCount > 0 && (
            <div className="pt-1 border-t border-[var(--border-hairline)] flex justify-end">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="hig-caption font-medium text-[var(--accent-ink)] hover:underline underline-offset-2 py-1"
              >
                View {hiddenCount} more priority {hiddenCount === 1 ? 'item' : 'items'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

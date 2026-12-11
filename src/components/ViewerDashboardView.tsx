import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileCheck2,
  LayoutGrid,
  Lock,
  LogOut,
  RefreshCw,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import { useIntegrations } from '../context/IntegrationContext';
import { useRentalStore } from '../context/RentalStore';
import { formatDateShort, formatNaira } from '../utils/format';
import type { NextRentDueUrgency } from '../utils/multiYearArrears';
import { GoogleSignInButton } from './GoogleSignInButton';
import { StatusBadge } from './StatusBadge';
import { SearchInput } from './TableToolbarControls';
import { ViewerLegalPanel } from './ViewerLegalPanel';
import {
  rankPriorityActions,
  readPriorityDismissed,
  VIEWER_PRIORITY_DISMISSED_KEY,
  writePriorityDismissed,
  type PriorityAction,
} from '../utils/overviewPriority';
import { OverviewPriorityActions, type DecisionChip } from './OverviewPriorityActions';

type ViewerSectionTab = 'units' | 'next-dues' | 'arrears' | 'receipts';

function getNextDueColors(urgency?: NextRentDueUrgency) {
  if (urgency === 'Overdue') {
    return { bg: 'var(--status-danger-bg)', ink: 'var(--status-danger-ink)' };
  }
  if (urgency === 'Due Soon') {
    return { bg: 'var(--status-warning-bg)', ink: 'var(--status-warning-ink)' };
  }
  if (urgency === 'Upcoming') {
    return { bg: 'var(--status-info-bg)', ink: 'var(--status-info-ink)' };
  }
  return { bg: 'var(--status-neutral-bg)', ink: 'var(--status-neutral-ink)' };
}

function formatCountdown(daysUntilDue?: number): string {
  if (daysUntilDue === undefined) return '—';
  if (daysUntilDue < 0) return `${Math.abs(daysUntilDue)}d overdue`;
  if (daysUntilDue === 0) return 'Due today';
  return `in ${daysUntilDue}d`;
}

function getReceiptTone(
  status: string
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'Issued') return 'success';
  if (status === 'Overdue' || status === 'Correction Required') return 'danger';
  if (status === 'Notified' || status === 'Acknowledged' || status === 'Created') {
    return 'warning';
  }
  return 'neutral';
}

export function ViewerDashboardView() {
  const {
    state,
    viewerSummary,
    viewerAccessStatus,
    viewerAccessError,
    openOwnWorkspace,
  } = useRentalStore();
  const {
    gmailUser,
    isGmailSigningIn,
    gmailError,
    connectGmail,
    disconnectGmail,
  } = useIntegrations();
  const [section, setSection] = useState<ViewerSectionTab>('units');
  const [lens, setLens] = useState<'operations' | 'legal'>('operations');
  const [search, setSearch] = useState('');
  const [dueUrgencyFilter, setDueUrgencyFilter] = useState<'all' | NextRentDueUrgency>('all');
  const [arrearsOnlyOverdue, setArrearsOnlyOverdue] = useState(false);
  const [receiptFilter, setReceiptFilter] = useState<'all' | 'issued' | 'pending'>('all');
  const [priorityDismissed, setPriorityDismissed] = useState<boolean>(() =>
    readPriorityDismissed(
      typeof window !== 'undefined' ? window.localStorage : undefined,
      VIEWER_PRIORITY_DISMISSED_KEY
    )
  );

  const handleDismissPriority = () => {
    setPriorityDismissed(true);
    if (typeof window !== 'undefined') {
      writePriorityDismissed(window.localStorage, VIEWER_PRIORITY_DISMISSED_KEY, true);
    }
  };

  const handleRestorePriority = () => {
    setPriorityDismissed(false);
    if (typeof window !== 'undefined') {
      writePriorityDismissed(window.localStorage, VIEWER_PRIORITY_DISMISSED_KEY, false);
    }
  };

  const q = search.trim().toLowerCase();

  const filteredUnits = useMemo(() => {
    if (!q) return viewerSummary.units;
    return viewerSummary.units.filter((u) => {
      const searchable = [
        u.unitCode,
        u.unitName,
        u.floorOrWing,
        u.apartmentCategory,
        u.displayType,
        ...u.features,
        u.occupancyStatus,
        u.occupantDisplayName,
        u.occupantAlias || '',
        u.nextRentPeriodLabel || '',
        u.nextRentDueDate || '',
        u.latestReceiptNumber || '',
        u.latestReceiptStatus,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [viewerSummary.units, q]);

  const filteredUpcomingDues = useMemo(() => {
    return viewerSummary.upcomingDues.filter((item) => {
      if (dueUrgencyFilter !== 'all' && item.urgency !== dueUrgencyFilter) return false;
      if (!q) return true;
      const searchable = [
        item.unitCode,
        item.unitName,
        item.apartmentCategory,
        item.displayType,
        item.tenantName,
        item.tenantAlias || '',
        item.periodLabel,
        item.dueDate,
        item.source,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [viewerSummary.upcomingDues, dueUrgencyFilter, q]);

  const filteredArrears = useMemo(() => {
    return viewerSummary.arrears.filter((row) => {
      if (arrearsOnlyOverdue && !row.isOverdue) return false;
      if (!q) return true;
      const searchable = [
        row.unitCode,
        row.unitName,
        row.apartmentCategory,
        row.displayType,
        row.tenantDisplayName,
        row.tenantAlias || '',
        ...row.unpaidPeriods,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [viewerSummary.arrears, arrearsOnlyOverdue, q]);

  const filteredReceipts = useMemo(() => {
    return viewerSummary.receipts.filter((row) => {
      if (receiptFilter === 'issued' && !row.isIssued) return false;
      if (receiptFilter === 'pending' && row.isIssued) return false;
      if (!q) return true;
      const searchable = [
        row.paymentRef,
        row.unitCode,
        row.unitName,
        row.tenantDisplayName,
        row.tenantAlias || '',
        row.periodCovered,
        row.status,
        row.officialReceiptNumber || '',
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [viewerSummary.receipts, receiptFilter, q]);

  // Read-only decision band for the Operations (co-manager) lens: the same
  // decision-first ranking the admin sees, built only from viewer-readable data
  // and rendered without action CTAs.
  const viewerPriorityActions = useMemo<PriorityAction[]>(() => {
    const actions: PriorityAction[] = [];
    for (const row of viewerSummary.arrears) {
      if (!row.isOverdue || row.overdueAmount <= 0) continue;
      const months = Math.floor(row.maxDaysPastDue / 30);
      actions.push({
        id: `arrears-${row.tenantId}-${row.unitId}`,
        kind: 'overdue-arrears',
        tenantId: row.tenantId,
        unitId: row.unitId,
        unitCode: row.unitCode,
        badgeLabel: 'Overdue',
        amount: row.overdueAmount,
        ageDays: row.maxDaysPastDue,
        title: row.tenantDisplayName,
        subtitle: `${months >= 1 ? `${months}mo overdue` : `${row.maxDaysPastDue}d overdue`}`,
        recommendedAction: 'message',
      });
    }
    for (const due of viewerSummary.upcomingDues) {
      if (due.daysUntilDue < 0 || due.daysUntilDue > 30) continue;
      const amount = due.amountRemaining > 0 ? due.amountRemaining : due.expectedAmount;
      if (amount <= 0) continue;
      actions.push({
        id: `renewal-${due.id}`,
        kind: 'renewal-due',
        tenantId: due.tenantId,
        unitId: due.unitId,
        unitCode: due.unitCode,
        badgeLabel: 'Renewal ≤30d',
        amount,
        ageDays: Math.max(0, 30 - due.daysUntilDue),
        title: due.tenantName,
        subtitle: `Due in ${due.daysUntilDue}d · ${due.periodLabel}`,
        recommendedAction: 'review-renewal',
      });
    }
    return rankPriorityActions(actions, 6);
  }, [viewerSummary.arrears, viewerSummary.upcomingDues]);

  const viewerDecisionChips = useMemo<DecisionChip[]>(() => {
    const k = viewerSummary.kpis;
    const overdueSum = viewerSummary.arrears.reduce(
      (s, r) => (r.isOverdue ? s + r.overdueAmount : s),
      0
    );
    return [
      { id: 'overdue', label: 'Overdue rent', value: formatNaira(overdueSum), tone: 'danger' },
      {
        id: 'overdue-tenants',
        label: 'Overdue tenants',
        value: String(k.overdueTenantsCount),
        tone: 'warning',
      },
      { id: 'due-30', label: 'Due ≤30 days', value: String(k.dueWithin30DaysCount), tone: 'neutral' },
      {
        id: 'pending-receipts',
        label: 'Receipts pending',
        value: String(k.pendingReceiptsCount),
        tone: 'warning',
      },
    ];
  }, [viewerSummary.kpis, viewerSummary.arrears]);

  const handleSwitchAccount = async () => {
    await disconnectGmail();
    await connectGmail();
  };

  if (viewerAccessStatus === 'checking') {
    return (
      <div className="max-w-lg mx-auto py-12 sm:py-16" data-testid="viewer-checking-gate">
        <div className="hig-card p-6 sm:p-8 text-center space-y-4">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{
              backgroundColor: 'var(--status-info-bg)',
              color: 'var(--status-info-ink)',
            }}
          >
            <RefreshCw className="w-5 h-5 animate-spin" />
          </div>
          <h1 className="hig-title-2">Verifying Portfolio Access</h1>
          <p className="hig-callout">
            Checking your Google sign-in session and read-only permissions for this shared property workspace...
          </p>
        </div>
      </div>
    );
  }

  if (viewerAccessStatus === 'sign-in-required') {
    return (
      <div className="max-w-lg mx-auto py-8 sm:py-14" data-testid="viewer-auth-gate">
        <div className="hig-card p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[0.75rem] font-semibold"
              style={{
                backgroundColor: 'var(--status-info-bg)',
                color: 'var(--status-info-ink)',
              }}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Shared Read-Only Link</span>
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="hig-title-1">Sign in with Google to View Portfolio</h1>
            <p className="hig-callout">
              This shared property dashboard is restricted to authorized partners and stakeholders. Sign in with your authorized Google account to view unit occupancy, outstanding arrears, and issued receipts.
            </p>
          </div>

          <div className="pt-1 space-y-3">
            <GoogleSignInButton
              onClick={() => void connectGmail()}
              loading={isGmailSigningIn}
              label="Sign in with Google"
              loadingLabel="Signing in..."
            />
            {gmailError && (
              <p className="hig-footnote" style={{ color: 'var(--status-danger-ink)' }}>
                {gmailError}
              </p>
            )}
          </div>

          <div
            className="hig-card-inset p-3.5 text-[0.8125rem] text-[var(--ink-secondary)]"
          >
            Read-only access enforces strict privacy: tenant phone numbers, email addresses, internal notes, and administrative actions remain disabled.
          </div>
        </div>
      </div>
    );
  }

  if (viewerAccessStatus === 'unauthorized') {
    return (
      <div className="max-w-lg mx-auto py-8 sm:py-14" data-testid="viewer-unauthorized-gate">
        <div className="hig-card p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[0.75rem] font-semibold"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                color: 'var(--status-danger-ink)',
              }}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Access Restricted</span>
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="hig-title-1">Read-Only Access Not Authorized</h1>
            <p className="hig-callout">
              {viewerAccessError ||
                `${gmailUser?.email || 'Your Google account'} is not listed as an authorized read-only viewer for this workspace.`}
            </p>
            <p className="hig-footnote">
              Ask the property manager to add your Google email under{' '}
              <strong className="text-[var(--ink-primary)]">
                Settings &amp; Audit → Multi-User Read-Only Access &amp; Preview
              </strong>
              , or switch to an authorized Google account.
            </p>
          </div>

          {gmailError && (
            <p className="hig-footnote" style={{ color: 'var(--status-danger-ink)' }}>
              {gmailError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              disabled={isGmailSigningIn}
              className="hig-btn-primary"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{isGmailSigningIn ? 'Signing in...' : 'Switch Google Account'}</span>
            </button>
            <button
              type="button"
              onClick={() => void disconnectGmail()}
              className="hig-btn-secondary"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={openOwnWorkspace}
              className="hig-btn-secondary"
            >
              <span>Open My Own Workspace</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { kpis } = viewerSummary;

  return (
    <div className="space-y-6" data-testid="viewer-dashboard-root">
      {/* Read-Only Scope Header */}
      <div className="hig-card p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[0.75rem] font-semibold"
                style={{
                  backgroundColor: 'var(--status-info-bg)',
                  color: 'var(--status-info-ink)',
                }}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Read-Only Portfolio Dashboard</span>
              </span>
              <span className="hig-caption inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>Non-administrative view · As of {state.referenceDate}</span>
              </span>
            </div>
            <h1 className="hig-title-1 mt-2">{state.property.name}</h1>
            <p className="hig-callout mt-1">
              View unit occupancy, upcoming rent due dates, outstanding arrears, and official receipt issuance status. Editing and administrative controls are disabled in this view.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Dashboard lens"
            className="inline-flex shrink-0 self-start rounded-xl p-0.5"
            style={{
              backgroundColor: 'var(--bg-surface-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {(
              [
                { key: 'operations', label: 'Operations', Icon: LayoutGrid },
                { key: 'legal', label: 'Legal & recovery', Icon: Scale },
              ] as const
            ).map(({ key, label, Icon }) => {
              const active = lens === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setLens(key)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    boxShadow: active ? 'var(--shadow-card)' : 'none',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {!gmailUser && (
          <div
            className="hig-card-inset p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            data-testid="viewer-readonly-signin-banner"
          >
            <div className="space-y-0.5">
              <p className="text-[0.875rem] font-semibold text-[var(--ink-primary)]">
                Partner or Stakeholder? Sign in with Google
              </p>
              <p className="hig-caption">
                Authenticate with your authorized Google email to load the live shared cloud portfolio.
              </p>
              {gmailError && (
                <p className="hig-caption pt-0.5" style={{ color: 'var(--status-danger-ink)' }}>
                  {gmailError}
                </p>
              )}
            </div>
            <div className="shrink-0">
              <GoogleSignInButton
                onClick={() => void connectGmail()}
                loading={isGmailSigningIn}
                label="Sign in with Google"
                loadingLabel="Signing in..."
              />
            </div>
          </div>
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="hig-card p-4 sm:p-5 space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between">
            <span className="hig-caption font-semibold uppercase tracking-wider">
              Units &amp; Occupancy
            </span>
            <Building2 className="w-4 h-4 text-[var(--accent-ink)]" />
          </div>
          <div className="text-[1.5rem] sm:text-[1.75rem] font-semibold font-mono-nums tracking-tight text-[var(--ink-primary)]">
            {kpis.occupiedUnits} / {kpis.totalUnits}
            <span className="text-[0.875rem] font-normal text-[var(--ink-secondary)] ml-1.5">
              Occupied
            </span>
          </div>
          <p className="hig-footnote">
            {kpis.vacantUnits} Vacant
            {kpis.maintenanceUnits > 0 ? ` · ${kpis.maintenanceUnits} Maintenance` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSection('next-dues')}
          className="hig-card p-4 sm:p-5 space-y-1.5 sm:space-y-2 text-left hover:border-[var(--accent)] transition-colors"
          data-testid="viewer-kpi-next-due"
        >
          <div className="flex items-center justify-between">
            <span className="hig-caption font-semibold uppercase tracking-wider">
              Next Rent Due
            </span>
            <CalendarClock className="w-4 h-4 text-[var(--accent-ink)]" />
          </div>
          <div className="text-[1.375rem] sm:text-[1.625rem] font-semibold font-mono-nums tracking-tight text-[var(--ink-primary)]">
            {kpis.nextUpcomingDueDate ? formatDateShort(kpis.nextUpcomingDueDate) : 'None Scheduled'}
            {kpis.nextUpcomingUnitCode && (
              <span className="text-[0.8125rem] font-medium text-[var(--accent-ink)] ml-2">
                {kpis.nextUpcomingUnitCode} ({formatCountdown(kpis.nextUpcomingDays)})
              </span>
            )}
          </div>
          <p className="hig-footnote font-mono-nums">
            {kpis.dueWithin30DaysCount} due ≤ 30d · {kpis.dueWithin90DaysCount} due ≤ 90d
            {kpis.overdueRentCyclesCount > 0 ? ` · ${kpis.overdueRentCyclesCount} overdue` : ''}
          </p>
        </button>

        <div className="hig-card p-4 sm:p-5 space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between">
            <span className="hig-caption font-semibold uppercase tracking-wider">
              Who Owes (Arrears)
            </span>
            <AlertCircle
              className="w-4 h-4"
              style={{
                color:
                  kpis.totalArrearsAmount > 0
                    ? 'var(--status-danger-ink)'
                    : 'var(--status-success-ink)',
              }}
            />
          </div>
          <div
            className="text-[1.5rem] sm:text-[1.75rem] font-semibold font-mono-nums tracking-tight"
            style={{
              color:
                kpis.totalArrearsAmount > 0
                  ? 'var(--status-danger-ink)'
                  : 'var(--status-success-ink)',
            }}
          >
            {formatNaira(kpis.totalArrearsAmount)}
          </div>
          <p className="hig-footnote font-mono-nums">
            {kpis.owingTenantsCount} owing ({kpis.overdueTenantsCount} overdue) · Rent{' '}
            {formatNaira(kpis.rentArrearsAmount)} · Levy {formatNaira(kpis.levyArrearsAmount)}
            {kpis.otherArrearsAmount > 0
              ? ` · Other ${formatNaira(kpis.otherArrearsAmount)}`
              : ''}
          </p>
        </div>

        <div className="hig-card p-4 sm:p-5 space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between">
            <span className="hig-caption font-semibold uppercase tracking-wider">
              Receipts Issued
            </span>
            <FileCheck2 className="w-4 h-4 text-[var(--accent-ink)]" />
          </div>
          <div className="text-[1.5rem] sm:text-[1.75rem] font-semibold font-mono-nums tracking-tight text-[var(--ink-primary)]">
            {kpis.issuedReceiptsCount} / {kpis.totalReceiptRecords}
            <span className="text-[0.875rem] font-normal text-[var(--ink-secondary)] ml-1.5">
              Issued
            </span>
          </div>
          <p className="hig-footnote font-mono-nums">
            {kpis.pendingReceiptsCount} pending issuance
            {kpis.overdueReceiptsCount > 0
              ? ` (${kpis.overdueReceiptsCount} overdue SLA)`
              : ''}
          </p>
        </div>
      </div>

      {lens === 'operations' &&
        (!priorityDismissed ? (
          <OverviewPriorityActions
            title="What needs attention"
            subtitle="Read-only summary of overdue rent and imminent renewals"
            chips={viewerDecisionChips}
            actions={viewerPriorityActions}
            readOnly
            onDismiss={handleDismissPriority}
            emptyMessage="No overdue rent or imminent renewals in this portfolio right now."
          />
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleRestorePriority}
              className="hig-footnote text-[var(--accent-ink)] font-medium hover:underline underline-offset-2"
            >
              Show attention summary
            </button>
          </div>
        ))}

      {lens === 'legal' && (
        <ViewerLegalPanel summary={viewerSummary} settings={state.settings} />
      )}

      {/* Section Switcher & Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="hig-segmented w-full xl:w-fit overflow-x-auto" role="tablist" aria-label="Read-only sections">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'units'}
            data-active={section === 'units'}
            onClick={() => setSection('units')}
            className="hig-segmented-item whitespace-nowrap"
          >
            All Units &amp; Occupants ({kpis.totalUnits})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'next-dues'}
            data-active={section === 'next-dues'}
            onClick={() => setSection('next-dues')}
            className="hig-segmented-item whitespace-nowrap"
          >
            Next Rents Due ({viewerSummary.upcomingDues.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'arrears'}
            data-active={section === 'arrears'}
            onClick={() => setSection('arrears')}
            className="hig-segmented-item whitespace-nowrap"
          >
            Who Owes / Arrears ({kpis.owingTenantsCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'receipts'}
            data-active={section === 'receipts'}
            onClick={() => setSection('receipts')}
            className="hig-segmented-item whitespace-nowrap"
          >
            Receipts Issued ({kpis.totalReceiptRecords})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {section === 'next-dues' && (
            <div className="hig-segmented" role="group" aria-label="Due date window filter">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'Overdue', label: 'Overdue' },
                  { id: 'Due Soon', label: '≤ 30d' },
                  { id: 'Upcoming', label: '31–90d' },
                  { id: 'Scheduled', label: '> 90d' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-active={dueUrgencyFilter === opt.id}
                  onClick={() => setDueUrgencyFilter(opt.id)}
                  className="hig-segmented-item !min-h-[36px] !px-2.5 !text-[0.75rem]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          {section === 'arrears' && (
            <button
              type="button"
              onClick={() => setArrearsOnlyOverdue((v) => !v)}
              className="hig-btn-secondary !min-h-[40px] !text-[0.8125rem]"
              style={
                arrearsOnlyOverdue
                  ? {
                      backgroundColor: 'var(--status-danger-bg)',
                      color: 'var(--status-danger-ink)',
                      borderColor: 'transparent',
                    }
                  : undefined
              }
            >
              {arrearsOnlyOverdue ? 'Showing Overdue Only' : 'Filter: Overdue Only'}
            </button>
          )}
          {section === 'receipts' && (
            <div className="hig-segmented" role="group" aria-label="Receipt status filter">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'issued', label: 'Issued' },
                  { id: 'pending', label: 'Pending' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-active={receiptFilter === opt.id}
                  onClick={() => setReceiptFilter(opt.id)}
                  className="hig-segmented-item !min-h-[36px] !px-3 !text-[0.75rem]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search unit, tenant, due date, or receipt..."
            ariaLabel="Search read-only portfolio view"
            className="w-full sm:w-72"
          />
        </div>
      </div>

      {/* SECTION 1: ALL UNITS & OCCUPANTS */}
      {section === 'units' && (
        <div className="hig-card overflow-hidden">
          {filteredUnits.length === 0 ? (
            <div className="p-8 text-center text-[var(--ink-secondary)]">
              No units match your current search filter.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-hairline)]">
                {filteredUnits.map((u) => {
                  const dueColors = getNextDueColors(u.nextRentUrgency);
                  return (
                    <div key={u.unitId} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--ink-primary)]">
                            {u.unitCode} · {u.unitName}
                          </div>
                          <div className="hig-caption mt-0.5">
                            {u.apartmentCategory} · {u.displayType} · {u.floorOrWing}
                          </div>
                        </div>
                        <StatusBadge
                          label={u.occupancyStatus}
                          tone={
                            u.occupancyStatus === 'Occupied'
                              ? 'success'
                              : u.occupancyStatus === 'Vacant'
                              ? 'warning'
                              : 'neutral'
                          }
                        />
                      </div>

                      {u.features.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {u.features.map((feat) => (
                            <span
                              key={feat}
                              className="px-2 py-0.5 rounded-md text-[0.6875rem] font-medium border"
                              style={{
                                backgroundColor: 'var(--bg-surface-secondary)',
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--ink-secondary)',
                              }}
                            >
                              {feat}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-[0.8125rem] pt-1">
                        <div>
                          <span className="hig-caption block">Tenant / Occupant</span>
                          <span className="font-medium text-[var(--ink-primary)]">
                            {u.occupantDisplayName}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="hig-caption block">Arrears Balance</span>
                          <span
                            className="font-mono-nums font-semibold"
                            style={{
                              color:
                                u.totalOwed > 0
                                  ? 'var(--status-danger-ink)'
                                  : 'var(--status-success-ink)',
                            }}
                          >
                            {u.totalOwed > 0 ? formatNaira(u.totalOwed) : 'Settled (₦0)'}
                          </span>
                        </div>
                      </div>

                      {u.nextRentDueDate && (
                        <div className="hig-card-inset p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[0.75rem]">
                            <span className="hig-caption">
                              Next Rent Due:{' '}
                              <strong className="font-mono-nums text-[var(--ink-primary)]">
                                {formatDateShort(u.nextRentDueDate)}
                              </strong>
                            </span>
                            <span
                              className="px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold font-mono-nums"
                              style={{ backgroundColor: dueColors.bg, color: dueColors.ink }}
                            >
                              {formatCountdown(u.daysUntilNextRent)}
                            </span>
                          </div>
                          {u.nextRentPeriodLabel && (
                            <div className="hig-caption truncate">
                              {u.nextRentPeriodLabel}
                              {u.nextRentRemainingAmount !== undefined
                                ? ` · ${formatNaira(u.nextRentRemainingAmount)} remaining`
                                : ''}
                            </div>
                          )}
                          {(u.nextRentPaidAmount ?? 0) > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[0.6875rem] font-mono-nums">
                                <span style={{ color: 'var(--status-success-ink)' }}>
                                  {u.nextRentProgressPct}% pre-paid ({u.nextRentTrancheCount} tranche
                                  {u.nextRentTrancheCount === 1 ? '' : 's'})
                                </span>
                                <span className="text-[var(--ink-tertiary)]">
                                  {formatNaira(u.nextRentPaidAmount ?? 0)} /{' '}
                                  {formatNaira(u.nextRentExpectedAmount ?? 0)}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-tertiary)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#34C759]"
                                  style={{ width: `${u.nextRentProgressPct ?? 0}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
                        <span className="hig-caption">Latest Receipt</span>
                        <div className="flex items-center gap-2">
                          {u.latestReceiptNumber && (
                            <span className="font-mono-nums text-[0.75rem] text-[var(--ink-primary)]">
                              #{u.latestReceiptNumber}
                            </span>
                          )}
                          <StatusBadge
                            label={u.latestReceiptStatus}
                            tone={getReceiptTone(u.latestReceiptStatus)}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[0.75rem] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-secondary)',
                      }}
                    >
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4">Apartment &amp; Features</th>
                      <th className="py-3 px-4">Occupant / Tenant</th>
                      <th className="py-3 px-4">Next Rent Due</th>
                      <th className="py-3 px-4">Arrears Standing</th>
                      <th className="py-3 px-4">Receipt Issuance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[0.875rem]">
                    {filteredUnits.map((u) => {
                      const dueColors = getNextDueColors(u.nextRentUrgency);
                      return (
                        <tr key={u.unitId} className="hover:bg-[var(--bg-hover)] transition-colors">
                          <td className="py-3.5 px-4 align-top">
                            <div className="font-semibold text-[var(--ink-primary)]">{u.unitCode}</div>
                            <div className="hig-caption">{u.unitName}</div>
                            <div className="hig-caption opacity-80">{u.floorOrWing}</div>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold"
                                style={{
                                  backgroundColor:
                                    u.apartmentCategory === 'Commercial'
                                      ? 'var(--status-info-bg)'
                                      : 'var(--status-neutral-bg)',
                                  color:
                                    u.apartmentCategory === 'Commercial'
                                      ? 'var(--status-info-ink)'
                                      : 'var(--status-neutral-ink)',
                                }}
                              >
                                {u.apartmentCategory}
                              </span>
                              <span className="font-medium text-[var(--ink-primary)]">
                                {u.displayType}
                              </span>
                            </div>
                            {u.features.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {u.features.slice(0, 4).map((feat) => (
                                  <span
                                    key={feat}
                                    className="px-2 py-0.5 rounded-md text-[0.6875rem] border"
                                    style={{
                                      backgroundColor: 'var(--bg-surface-secondary)',
                                      borderColor: 'var(--border-hairline)',
                                      color: 'var(--ink-secondary)',
                                    }}
                                  >
                                    {feat}
                                  </span>
                                ))}
                                {u.features.length > 4 && (
                                  <span className="hig-caption px-1">
                                    +{u.features.length - 4} more
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div className="font-medium text-[var(--ink-primary)]">
                              {u.occupantDisplayName}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusBadge
                                label={u.occupancyStatus}
                                tone={
                                  u.occupancyStatus === 'Occupied'
                                    ? 'success'
                                    : u.occupancyStatus === 'Vacant'
                                    ? 'warning'
                                    : 'neutral'
                                }
                              />
                              {u.rentCycle && <span className="hig-caption">{u.rentCycle}</span>}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 align-top min-w-[180px]">
                            {u.nextRentDueDate ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono-nums font-semibold text-[var(--ink-primary)] whitespace-nowrap">
                                    {formatDateShort(u.nextRentDueDate)}
                                  </span>
                                  <span
                                    className="px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold font-mono-nums whitespace-nowrap"
                                    style={{ backgroundColor: dueColors.bg, color: dueColors.ink }}
                                  >
                                    {formatCountdown(u.daysUntilNextRent)}
                                  </span>
                                </div>
                                {u.nextRentPeriodLabel && (
                                  <div className="hig-caption truncate">{u.nextRentPeriodLabel}</div>
                                )}
                                {(u.nextRentPaidAmount ?? 0) > 0 && (
                                  <div className="space-y-1">
                                    <div className="text-[0.6875rem] font-mono-nums" style={{ color: 'var(--status-success-ink)' }}>
                                      {u.nextRentProgressPct}% paid · {u.nextRentTrancheCount} tranche
                                      {u.nextRentTrancheCount === 1 ? '' : 's'}
                                    </div>
                                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-secondary)] overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-[#34C759]"
                                        style={{ width: `${u.nextRentProgressPct ?? 0}%` }}
                                      />
                                    </div>
                                  </div>
                                )}
                                {u.rentCycleStatuses.length > 0 && (
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    {u.rentCycleStatuses.slice(-2).map((cyc) => (
                                      <span
                                        key={`${cyc.periodLabel}-${cyc.dueDate}`}
                                        className="px-1.5 py-0.5 rounded text-[0.65rem] font-mono-nums border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] text-[var(--ink-secondary)]"
                                      >
                                        {cyc.periodLabel}:{' '}
                                        {cyc.status === 'Paid / Settled'
                                          ? 'Settled'
                                          : cyc.status === 'Partially Paid'
                                          ? `${cyc.progressPct}%`
                                          : 'Due'}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="hig-caption">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            {u.totalOwed > 0 ? (
                              <div className="space-y-1">
                                <div
                                  className="font-mono-nums font-semibold"
                                  style={{ color: 'var(--status-danger-ink)' }}
                                >
                                  {formatNaira(u.totalOwed)}
                                </div>
                                <div className="hig-caption font-mono-nums">
                                  {u.rentOwed > 0 ? `Rent ${formatNaira(u.rentOwed)}` : 'Rent ₦0'}
                                  {u.securityLevyOwed > 0
                                    ? ` · Levy ${formatNaira(u.securityLevyOwed)}`
                                    : ''}
                                  {u.otherOwed > 0 ? ` · Other ${formatNaira(u.otherOwed)}` : ''}
                                </div>
                                <StatusBadge
                                  label={u.arrearsLabel}
                                  tone={u.arrearsLabel === 'Overdue' ? 'danger' : 'warning'}
                                />
                              </div>
                            ) : (
                              <StatusBadge
                                label={u.arrearsLabel}
                                tone={u.arrearsLabel === 'Vacant' ? 'neutral' : 'success'}
                              />
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div className="space-y-1">
                              <StatusBadge
                                label={u.latestReceiptStatus}
                                tone={getReceiptTone(u.latestReceiptStatus)}
                              />
                              {u.latestReceiptNumber && (
                                <div className="hig-caption font-mono-nums text-[var(--ink-primary)]">
                                  #{u.latestReceiptNumber}
                                  {u.latestReceiptDate ? ` · ${u.latestReceiptDate}` : ''}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 1B: NEXT RENTS DUE TIMELINE */}
      {section === 'next-dues' && (
        <div className="hig-card overflow-hidden" data-testid="viewer-next-dues-section">
          {filteredUpcomingDues.length === 0 ? (
            <div className="p-8 text-center text-[var(--ink-secondary)]">
              No rent due dates match your current search or window filter.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-hairline)]">
                {filteredUpcomingDues.map((item) => {
                  const dueColors = getNextDueColors(item.urgency);
                  return (
                    <div key={item.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono-nums font-semibold text-[0.9375rem] text-[var(--ink-primary)]">
                              {formatDateShort(item.dueDate)}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold font-mono-nums"
                              style={{ backgroundColor: dueColors.bg, color: dueColors.ink }}
                            >
                              {formatCountdown(item.daysUntilDue)}
                            </span>
                          </div>
                          <div className="font-semibold text-[var(--ink-primary)] mt-1">
                            {item.unitCode} · {item.tenantName}
                          </div>
                          <div className="hig-caption">
                            {item.apartmentCategory} · {item.displayType} · {item.periodLabel}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                            {formatNaira(item.amountRemaining)}
                          </div>
                          <div className="hig-caption">
                            {item.amountPaid > 0 ? 'remaining' : item.source}
                          </div>
                        </div>
                      </div>

                      {item.amountPaid > 0 && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[0.72rem] font-mono-nums">
                            <span style={{ color: 'var(--status-success-ink)' }}>
                              Paid {formatNaira(item.amountPaid)} ({item.progressPct}%)
                            </span>
                            <span className="text-[var(--ink-tertiary)]">
                              {item.trancheCount} tranche{item.trancheCount === 1 ? '' : 's'}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-secondary)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#34C759]"
                              style={{ width: `${item.progressPct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[0.75rem] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-secondary)',
                      }}
                    >
                      <th className="py-3 px-4">Due Date &amp; Countdown</th>
                      <th className="py-3 px-4">Unit &amp; Type</th>
                      <th className="py-3 px-4">Occupant / Tenant</th>
                      <th className="py-3 px-4">Rent Cycle &amp; Settlement Progress</th>
                      <th className="py-3 px-4 text-right">Rent Amount</th>
                      <th className="py-3 px-4 text-right">Paid So Far</th>
                      <th className="py-3 px-4 text-right">Remaining Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[0.875rem]">
                    {filteredUpcomingDues.map((item) => {
                      const dueColors = getNextDueColors(item.urgency);
                      return (
                        <tr key={item.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                              {formatDateShort(item.dueDate)}
                            </div>
                            <span
                              className="inline-block mt-1 px-2 py-0.5 rounded-md text-[0.6875rem] font-semibold font-mono-nums"
                              style={{ backgroundColor: dueColors.bg, color: dueColors.ink }}
                            >
                              {formatCountdown(item.daysUntilDue)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <div className="font-semibold text-[var(--ink-primary)]">
                              {item.unitCode} · {item.unitName}
                            </div>
                            <div className="hig-caption">
                              {item.apartmentCategory} · {item.displayType}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 align-top font-medium text-[var(--ink-primary)]">
                            {item.tenantName}
                          </td>
                          <td className="py-3.5 px-4 align-top min-w-[200px]">
                            <div className="font-medium text-[var(--ink-primary)]">
                              {item.periodLabel}
                            </div>
                            <div className="hig-caption">{item.source}</div>
                            {item.amountPaid > 0 && (
                              <div className="mt-1.5 space-y-1">
                                <div className="flex items-center justify-between text-[0.6875rem] font-mono-nums">
                                  <span style={{ color: 'var(--status-success-ink)' }}>
                                    {item.progressPct}% pre-paid
                                  </span>
                                  <span className="text-[var(--ink-tertiary)]">
                                    {item.trancheCount} tranche{item.trancheCount === 1 ? '' : 's'}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-secondary)] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#34C759]"
                                    style={{ width: `${item.progressPct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top text-right font-mono-nums text-[var(--ink-secondary)]">
                            {formatNaira(item.expectedAmount)}
                          </td>
                          <td
                            className="py-3.5 px-4 align-top text-right font-mono-nums"
                            style={{
                              color:
                                item.amountPaid > 0
                                  ? 'var(--status-success-ink)'
                                  : 'var(--ink-tertiary)',
                            }}
                          >
                            {formatNaira(item.amountPaid)}
                          </td>
                          <td
                            className="py-3.5 px-4 align-top text-right font-mono-nums font-semibold"
                            style={{
                              color:
                                item.urgency === 'Overdue'
                                  ? 'var(--status-danger-ink)'
                                  : 'var(--ink-primary)',
                            }}
                          >
                            {formatNaira(item.amountRemaining)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 2: WHO OWES / ARREARS */}
      {section === 'arrears' && (
        <div className="hig-card overflow-hidden">
          {filteredArrears.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2
                className="w-8 h-8 mx-auto"
                style={{ color: 'var(--status-success-ink)' }}
              />
              <p className="font-semibold text-[var(--ink-primary)]">
                {viewerSummary.arrears.length === 0
                  ? 'All units are fully settled with zero outstanding arrears.'
                  : 'No owing accounts match your filter.'}
              </p>
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-hairline)]">
                {filteredArrears.map((row) => (
                  <div key={`${row.tenantId}-${row.unitId}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--ink-primary)]">
                          {row.tenantDisplayName}
                        </div>
                        <div className="hig-caption">
                          {row.unitCode} · {row.displayType}
                        </div>
                      </div>
                      <StatusBadge
                        label={row.isOverdue ? `${row.maxDaysPastDue}d Overdue` : 'Due'}
                        tone={row.isOverdue ? 'danger' : 'warning'}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[0.75rem] font-mono-nums">
                      <div>
                        <span className="hig-caption block">Rent</span>
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {formatNaira(row.rentOwed)}
                        </span>
                      </div>
                      <div>
                        <span className="hig-caption block">Security Levy</span>
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {formatNaira(row.securityLevyOwed)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="hig-caption block">Total Owed</span>
                        <span
                          className="font-semibold"
                          style={{ color: 'var(--status-danger-ink)' }}
                        >
                          {formatNaira(row.totalOwed)}
                        </span>
                      </div>
                    </div>
                    <div className="hig-caption">
                      Unpaid: {row.unpaidPeriods.join(', ')}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[0.75rem] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-secondary)',
                      }}
                    >
                      <th className="py-3 px-4">Tenant</th>
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4 text-right">Rent Owed</th>
                      <th className="py-3 px-4 text-right">Security Levy Owed</th>
                      <th className="py-3 px-4 text-right">Other Charges</th>
                      <th className="py-3 px-4 text-right">Total Balance</th>
                      <th className="py-3 px-4">Standing &amp; Periods</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[0.875rem]">
                    {filteredArrears.map((row) => (
                      <tr
                        key={`${row.tenantId}-${row.unitId}`}
                        className="hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <td className="py-3.5 px-4 align-top font-semibold text-[var(--ink-primary)]">
                          {row.tenantDisplayName}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-[var(--ink-primary)]">{row.unitCode}</div>
                          <div className="hig-caption">{row.displayType}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right font-mono-nums">
                          {formatNaira(row.rentOwed)}
                        </td>
                        <td className="py-3.5 px-4 align-top text-right font-mono-nums">
                          {formatNaira(row.securityLevyOwed)}
                        </td>
                        <td className="py-3.5 px-4 align-top text-right font-mono-nums">
                          {formatNaira(row.otherOwed)}
                        </td>
                        <td
                          className="py-3.5 px-4 align-top text-right font-mono-nums font-semibold"
                          style={{ color: 'var(--status-danger-ink)' }}
                        >
                          {formatNaira(row.totalOwed)}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <StatusBadge
                            label={
                              row.isOverdue ? `Overdue · ${row.maxDaysPastDue}d past due` : 'Due'
                            }
                            tone={row.isOverdue ? 'danger' : 'warning'}
                          />
                          <div className="hig-caption mt-1">{row.unpaidPeriods.join(', ')}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 3: RECEIPTS ISSUED */}
      {section === 'receipts' && (
        <div className="hig-card overflow-hidden">
          {filteredReceipts.length === 0 ? (
            <div className="p-8 text-center text-[var(--ink-secondary)]">
              No receipt records match your current filter.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-hairline)]">
                {filteredReceipts.map((r) => (
                  <div key={r.receiptId} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--ink-primary)]">
                          {r.tenantDisplayName}
                        </div>
                        <div className="hig-caption">
                          {r.unitCode} · {r.paymentRef} · Paid {r.datePaid}
                        </div>
                      </div>
                      <StatusBadge label={r.status} tone={getReceiptTone(r.status)} />
                    </div>
                    <div className="flex items-center justify-between text-[0.8125rem]">
                      <span className="text-[var(--ink-secondary)]">{r.periodCovered}</span>
                      <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                        {formatNaira(r.amount)}
                      </span>
                    </div>
                    <div className="hig-caption font-mono-nums">
                      {r.isIssued && r.officialReceiptNumber
                        ? `Official Receipt #${r.officialReceiptNumber} · Issued ${r.issuedDate || ''}`
                        : 'Official receipt not yet issued'}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[0.75rem] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-secondary)',
                      }}
                    >
                      <th className="py-3 px-4">Payment Ref &amp; Date</th>
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4">Tenant</th>
                      <th className="py-3 px-4">Period Covered</th>
                      <th className="py-3 px-4 text-right">Amount Paid</th>
                      <th className="py-3 px-4">Receipt Status</th>
                      <th className="py-3 px-4">Official Receipt #</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[0.875rem]">
                    {filteredReceipts.map((r) => (
                      <tr key={r.receiptId} className="hover:bg-[var(--bg-hover)] transition-colors">
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                            {r.paymentRef}
                          </div>
                          <div className="hig-caption font-mono-nums">{r.datePaid}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-[var(--ink-primary)]">{r.unitCode}</div>
                          <div className="hig-caption">{r.unitName}</div>
                        </td>
                        <td className="py-3.5 px-4 align-top font-medium text-[var(--ink-primary)]">
                          {r.tenantDisplayName}
                        </td>
                        <td className="py-3.5 px-4 align-top text-[var(--ink-secondary)]">
                          {r.periodCovered}
                        </td>
                        <td className="py-3.5 px-4 align-top text-right font-mono-nums font-semibold text-[var(--ink-primary)]">
                          {formatNaira(r.amount)}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <StatusBadge label={r.status} tone={getReceiptTone(r.status)} />
                        </td>
                        <td className="py-3.5 px-4 align-top font-mono-nums">
                          {r.isIssued && r.officialReceiptNumber ? (
                            <div>
                              <div className="font-semibold text-[var(--ink-primary)]">
                                #{r.officialReceiptNumber}
                              </div>
                              {r.issuedDate && (
                                <div className="hig-caption">Issued {r.issuedDate}</div>
                              )}
                            </div>
                          ) : (
                            <span className="hig-caption">Pending issuance</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

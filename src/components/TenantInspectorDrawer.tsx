import React, { useState } from 'react';
import { AlertTriangle, BellOff, BellRing, Calendar, CalendarClock, CheckCircle2, FileText, Pencil, Plus, RefreshCw, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { useRentalStore } from '../context/RentalStore';
import type { BehaviourIndicator, RentCycle } from '../types/rental';
import { getUnitDisplayType, inferApartmentCategoryFromUnitType } from '../data/unitStructures';
import { formatDateShort, formatNaira, formatPaymentTimestamp, formatTenantName, getTenantLegalName, parseCurrencyValue } from '../utils/format';
import { analyzeTenantArrears, buildNextRentDueSchedule } from '../utils/multiYearArrears';
import {
  getEffectivePaymentRentYear,
  getObligationCategoryLabel,
  getTenantObligationYearSummaries,
} from '../utils/paymentReconciliation';
import { AddCycleObligationInline } from './AddCycleObligationInline';
import { CurrencyInput } from './CurrencyInput';
import { DeletePaymentConfirmModal, ReversePaymentModal } from './PaymentLifecycleModals';
import { DeleteTenantConfirmModal, EditTenantModal } from './PortfolioEditModals';
import { StatusBadge } from './StatusBadge';

export function TenantInspectorDrawer() {
  const {
    state,
    computedObligations,
    tenantBehaviours,
    evaluatedCommitments,
    selectedTenantIdForDrawer,
    setSelectedTenantIdForDrawer,
    setPreselectedTenantForPayment,
    setPreselectedObligationIdForPayment,
    setOpenRecordPaymentModal,
    setEditingPaymentId,
    restorePayment,
    openComposerFor,
    openCalendarSyncFor,
    toggleTenantNotificationPause,
    overrideTenantBehaviour,
    renewAgreement,
    toggleObligationReview,
  } = useRentalStore();

  const [showRenewForm, setShowRenewForm] = useState(false);
  const [renewRent, setRenewRent] = useState('');
  const [renewLevy, setRenewLevy] = useState(String(state.settings.securityLevyAmount));
  const [renewStart, setRenewStart] = useState('2027-09-01');
  const [renewEnd, setRenewEnd] = useState('2028-08-31');
  const [renewDue, setRenewDue] = useState('2027-09-01');
  const [renewCycle, setRenewCycle] = useState<RentCycle>('Yearly');
  const [renewLabel, setRenewLabel] = useState('2027/2028 Renewal Rent');
  const [renewError, setRenewError] = useState('');

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideValue, setOverrideValue] = useState<BehaviourIndicator | ''>('');
  const [overrideReason, setOverrideReason] = useState('');

  const [pauseReason, setPauseReason] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showAddCycleForm, setShowAddCycleForm] = useState(false);
  const [reversePaymentId, setReversePaymentId] = useState<string | null>(null);
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [paymentActionNotice, setPaymentActionNotice] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  if (!selectedTenantIdForDrawer) return null;

  const tenant = state.tenants.find((t) => t.id === selectedTenantIdForDrawer);
  if (!tenant) return null;

  const tenantAgreements = state.agreements
    .filter((a) => a.tenantId === tenant.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const activeAgreement = tenantAgreements.find((a) => a.status === 'Active');

  const tenantObligations = computedObligations.filter(
    (c) => c.obligation.tenantId === tenant.id
  );
  const arrearsProfile = analyzeTenantArrears(tenant.id, computedObligations);
  const totalOutstanding = arrearsProfile.totalOutstanding;
  const tenantPayments = state.payments.filter((p) => p.tenantId === tenant.id);
  const yearSummaries = getTenantObligationYearSummaries(
    tenant.id,
    computedObligations,
    state.payments
  );
  const tenantNextDue = buildNextRentDueSchedule(
    state.agreements,
    computedObligations,
    state.units,
    state.tenants,
    state.payments,
    state.referenceDate
  ).find((d) => d.tenantId === tenant.id);
  const tenantCommitments = evaluatedCommitments.filter(
    (c) => c.commitment.tenantId === tenant.id
  );
  const behaviour = tenantBehaviours[tenant.id] || 'Current';
  const activeUnit = activeAgreement
    ? state.units.find((u) => u.id === activeAgreement.unitId)
    : undefined;

  const handleOpenComposerFromDrawer = () => {
    const lines = [
      ...arrearsProfile.unpaidRentCycles.map(
        (c) => `• ${c.periodLabel}: ${formatNaira(c.amountOutstanding)} (Due ${formatDateShort(c.dueDate)})`
      ),
      ...arrearsProfile.unpaidLevyCycles.map(
        (c) => `• ${c.periodLabel}: ${formatNaira(c.amountOutstanding)}`
      ),
      ...arrearsProfile.unpaidOtherCycles.map(
        (c) => `• ${c.periodLabel}: ${formatNaira(c.amountOutstanding)}`
      ),
    ];

    const tenantDisplayName = formatTenantName(tenant);
    const tenantGreetingName = tenant.firstName?.trim() || tenant.alias?.trim() || tenant.lastName?.trim() || 'Tenant';

    openComposerFor({
      directoryRecipientIds: [`tenant:${tenant.id}`],
      linkedTenantId: tenant.id,
      channelMode: 'Both',
      intent: arrearsProfile.isMultiYear ? 'Multi-Year Arrears Notice' : 'Tenant Notice',
      subject:
        totalOutstanding > 0
          ? `${arrearsProfile.isMultiYear ? 'URGENT Multi-Year Arrears' : 'Outstanding Dues'}: ${activeUnit?.code || 'Unit'} — ${tenantDisplayName}`
          : `Tenancy Communication: ${activeUnit?.code || 'Unit'} — ${state.property.name}`,
      emailBody:
        totalOutstanding > 0
          ? `Dear ${tenantDisplayName},\n\nOur ledger for ${activeUnit?.code || 'your unit'} at ${state.property.name} shows a total open balance of ${formatNaira(totalOutstanding)}:\n\n${lines.join('\n')}\n\nPlease remit payment and confirm details with ${state.property.managerName}.\n\nRegards,\n${state.property.managerName}`
          : `Dear ${tenantDisplayName},\n\nWriting from ${state.property.name} regarding ${activeUnit?.code || 'your tenancy'}.\n\nRegards,\n${state.property.managerName}`,
      smsBody:
        totalOutstanding > 0
          ? `${state.property.name}: Dear ${tenantGreetingName}, your ${activeUnit?.code || ''} balance is ${formatNaira(totalOutstanding)} (${arrearsProfile.unpaidYears.join(', ') || 'open dues'}). Please remit & confirm.`
          : `${state.property.name}: Hello ${tenantGreetingName}, please contact ${state.property.managerName} regarding ${activeUnit?.code || 'your tenancy'}.`,
    });
  };

  const handleOpenRenew = () => {
    if (activeAgreement) {
      setRenewRent(String(activeAgreement.agreedRent));
      setRenewLevy(String(activeAgreement.securityLevy));
      setRenewCycle(activeAgreement.rentCycle);
      const nextYear = Number(activeAgreement.endDate.slice(0, 4));
      setRenewStart(activeAgreement.endDate);
      setRenewEnd(`${nextYear + 1}${activeAgreement.endDate.slice(4)}`);
      setRenewDue(activeAgreement.endDate);
      setRenewLabel(`${nextYear}/${nextYear + 1} Renewal Rent`);
    }
    setRenewError('');
    setShowRenewForm(true);
  };

  const handleSubmitRenew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAgreement) return;
    const res = renewAgreement({
      previousAgreementId: activeAgreement.id,
      agreedRent: parseCurrencyValue(renewRent),
      securityLevy: parseCurrencyValue(renewLevy),
      rentCycle: renewCycle,
      startDate: renewStart,
      endDate: renewEnd,
      dueDate: renewDue,
      rentalPeriodLabel: renewLabel,
    });
    if (!res.ok) {
      setRenewError(res.error || 'Failed to renew agreement.');
      return;
    }
    setShowRenewForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tenant-drawer-title"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-surface)] h-full shadow-[var(--shadow-sheet)] border-l border-[var(--border-hairline)] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 id="tenant-drawer-title" className="hig-title-3">
                {getTenantLegalName(tenant) || tenant.alias || 'Unknown Tenant'}
              </h3>
              <StatusBadge label={behaviour} />
              {arrearsProfile.isMultiYear && <StatusBadge label="Multi-Year Debtor" />}
              {tenant.notificationsPaused && <StatusBadge label="Reminders Paused" tone="warning" />}
            </div>
            <p className="hig-footnote mt-1 break-words">
              {getTenantLegalName(tenant) && tenant.alias?.trim() ? (
                <>
                  <span className="font-medium text-[var(--ink-secondary)]">
                    aka &ldquo;{tenant.alias.trim()}&rdquo;
                  </span>{' '}
                  <span aria-hidden="true">·</span>{' '}
                </>
              ) : null}
              {tenant.phone || 'No phone'} <span aria-hidden="true">·</span> {tenant.email || 'No email'}
              {activeUnit && ` · ${activeUnit.code}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedTenantIdForDrawer(null)}
            className="hig-touch-icon shrink-0"
            aria-label="Close tenant inspector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
          {/* Multi-Year / Multiple Dues Alert Banner */}
          {(arrearsProfile.isMultiYear || arrearsProfile.hasMultipleDues) && totalOutstanding > 0 && (
            <div
              className={`p-4 rounded-2xl border flex items-start gap-3 ${
                arrearsProfile.isMultiYear
                  ? 'bg-[var(--status-danger-bg)] border-[var(--status-danger-ink)]/20 text-[var(--status-danger-ink)]'
                  : 'bg-[var(--status-warning-bg)] border-[var(--status-warning-ink)]/20 text-[var(--status-warning-ink)]'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="text-[13px] space-y-1">
                <p className="font-semibold">
                  {arrearsProfile.isMultiYear
                    ? `Multi-Year Arrears Alert (${arrearsProfile.unpaidYears.length} Cycles: ${arrearsProfile.unpaidYears.join(', ')})`
                    : 'Multiple Dues Open (Rent + Security Levy)'}
                </p>
                <p className="leading-relaxed">
                  Unpaid Rent: <strong className="font-mono-nums">{formatNaira(arrearsProfile.unpaidRentAmount)}</strong> ·
                  Unpaid Security Levy: <strong className="font-mono-nums">{formatNaira(arrearsProfile.unpaidLevyAmount)}</strong>
                  {arrearsProfile.unpaidOtherAmount > 0 && (
                    <>
                      {' '}· Unpaid Other Charges:{' '}
                      <strong className="font-mono-nums">{formatNaira(arrearsProfile.unpaidOtherAmount)}</strong>
                    </>
                  )}{' '}
                  · Oldest overdue: <strong className="font-mono-nums">{arrearsProfile.maxDaysPastDue}d</strong>
                </p>
              </div>
            </div>
          )}

          {/* Quick Balance & Actions */}
          <div className="hig-card-inset flex flex-col gap-4 p-4 sm:p-5">
            <div>
              <span className="hig-caption uppercase tracking-[0.04em] font-semibold block">
                Total Outstanding Balance
              </span>
              <p className="hig-title-1 font-mono-nums mt-0.5">
                {formatNaira(totalOutstanding)}
              </p>
              {tenantObligations.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[0.8125rem] tabular-nums">
                  <span
                    className="font-medium"
                    style={{
                      color:
                        arrearsProfile.unpaidRentAmount > 0
                          ? 'var(--ink-primary)'
                          : 'var(--status-success-ink)',
                    }}
                  >
                    Rent:{' '}
                    {arrearsProfile.unpaidRentAmount > 0
                      ? `${formatNaira(arrearsProfile.unpaidRentAmount)} Unpaid`
                      : '₦0 (Settled)'}
                  </span>
                  <span
                    className="font-medium"
                    style={{
                      color:
                        arrearsProfile.unpaidLevyAmount > 0
                          ? 'var(--status-warning-ink)'
                          : 'var(--status-success-ink)',
                    }}
                  >
                    Security Levy:{' '}
                    {arrearsProfile.unpaidLevyAmount > 0
                      ? `${formatNaira(arrearsProfile.unpaidLevyAmount)} Unpaid`
                      : '₦0 (Settled)'}
                  </span>
                  {arrearsProfile.unpaidOtherAmount > 0 && (
                    <span className="font-medium text-[var(--ink-primary)]">
                      Other Charges: {formatNaira(arrearsProfile.unpaidOtherAmount)} Unpaid
                    </span>
                  )}
                </div>
              )}
              <p className="hig-footnote mt-1.5">
                Historical late cycles recorded:{' '}
                <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                  {tenant.historicalLateCycles}
                </span>
              </p>

              {tenantNextDue && (
                <div
                  className="mt-3 p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor:
                      tenantNextDue.urgency === 'Overdue'
                        ? 'color-mix(in srgb, var(--status-danger-ink) 30%, transparent)'
                        : tenantNextDue.urgency === 'Due Soon'
                        ? 'color-mix(in srgb, var(--status-warning-ink) 35%, transparent)'
                        : 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CalendarClock
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{
                        color:
                          tenantNextDue.urgency === 'Overdue'
                            ? 'var(--status-danger-ink)'
                            : tenantNextDue.urgency === 'Due Soon'
                            ? 'var(--status-warning-ink)'
                            : 'var(--accent-ink)',
                      }}
                    />
                    <div className="min-w-0">
                      <span className="text-[0.8125rem] font-semibold text-[var(--ink-primary)] block">
                        Next Rent Due: {formatDateShort(tenantNextDue.dueDate)} ·{' '}
                        <span
                          className="font-mono-nums"
                          style={{
                            color:
                              tenantNextDue.urgency === 'Overdue'
                                ? 'var(--status-danger-ink)'
                                : tenantNextDue.urgency === 'Due Soon'
                                ? 'var(--status-warning-ink)'
                                : 'var(--accent-ink)',
                          }}
                        >
                          {tenantNextDue.daysUntilDue < 0
                            ? `${Math.abs(tenantNextDue.daysUntilDue)}d overdue`
                            : tenantNextDue.daysUntilDue === 0
                            ? 'Due today'
                            : `in ${tenantNextDue.daysUntilDue}d`}
                        </span>
                      </span>
                      <span className="hig-caption font-mono-nums block">
                        {tenantNextDue.periodLabel} ·{' '}
                        {tenantNextDue.amountPaid > 0
                          ? `${formatNaira(tenantNextDue.amountPaid)} of ${formatNaira(
                              tenantNextDue.expectedAmount
                            )} paid (${tenantNextDue.progressPct}%) · ${formatNaira(
                              tenantNextDue.amountRemaining
                            )} left`
                          : `${formatNaira(tenantNextDue.expectedAmount)} (${tenantNextDue.source})`}
                      </span>
                    </div>
                  </div>
                  <StatusBadge
                    label={tenantNextDue.urgency}
                    tone={
                      tenantNextDue.urgency === 'Overdue'
                        ? 'danger'
                        : tenantNextDue.urgency === 'Due Soon'
                        ? 'warning'
                        : tenantNextDue.urgency === 'Upcoming'
                        ? 'ink'
                        : 'neutral'
                    }
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOpenComposerFromDrawer}
                className="hig-btn-secondary"
              >
                <Send className="w-4 h-4" />
                <span>Send SMS / Email</span>
              </button>
              <button
                type="button"
                onClick={() => openCalendarSyncFor(tenant.id)}
                className="hig-btn-secondary"
              >
                <Calendar className="w-4 h-4" />
                <span>Calendar Reminder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreselectedObligationIdForPayment(null);
                  setPreselectedTenantForPayment(tenant.id);
                  setOpenRecordPaymentModal(true);
                }}
                className="hig-btn-primary"
              >
                Record Payment
              </button>
              {activeAgreement && (
                <button
                  type="button"
                  onClick={handleOpenRenew}
                  className="hig-btn-secondary"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Renew Agreement</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="hig-btn-secondary"
                aria-label={`Edit details for ${formatTenantName(tenant)}`}
              >
                <Pencil className="w-4 h-4" />
                <span>Edit Details</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteModal(true)}
                className="hig-btn-secondary"
                style={{ color: 'var(--status-danger-ink)' }}
                aria-label={`Delete ${formatTenantName(tenant)}`}
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {/* Notification Hold & Behaviour Override Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="hig-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="hig-subhead font-semibold text-[var(--ink-primary)]">Reminder Controls</span>
                <button
                  type="button"
                  onClick={() => {
                    const reason =
                      pauseReason.trim() ||
                      (tenant.notificationsPaused ? 'Resumed by Property Manager' : 'Temporary payment arrangement hold');
                    toggleTenantNotificationPause(tenant.id, !tenant.notificationsPaused, reason);
                    setPauseReason('');
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-2 text-[12.5px] font-semibold text-[var(--accent-ink)] hover:underline"
                >
                  {tenant.notificationsPaused ? (
                    <>
                      <BellRing className="w-4 h-4 text-[var(--status-success-ink)]" />
                      <span>Resume Reminders</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="w-4 h-4 text-[var(--status-warning-ink)]" />
                      <span>Pause Reminders</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={pauseReason}
                onChange={(e) => setPauseReason(e.target.value)}
                placeholder={tenant.pauseReason ? `Note: ${tenant.pauseReason}` : 'Reason for pause/resume...'}
                aria-label="Reason for reminder pause or resume"
                className="hig-input w-full"
              />
            </div>

            <div className="hig-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="hig-subhead font-semibold text-[var(--ink-primary)]">Internal Behaviour Flag</span>
                <button
                  type="button"
                  onClick={() => setOverrideOpen(!overrideOpen)}
                  className="min-h-[44px] px-2 text-[12.5px] font-semibold text-[var(--accent-ink)] hover:underline"
                >
                  {overrideOpen ? 'Close' : 'Override'}
                </button>
              </div>
              <p className="hig-footnote">
                {tenant.behaviourOverride
                  ? `Manual override: ${tenant.behaviourOverride} (${tenant.behaviourOverrideReason})`
                  : 'Auto-evaluated from payment history (internal only).'}
              </p>
              {overrideOpen && (
                <div className="space-y-2.5 pt-1">
                  <select
                    value={overrideValue}
                    onChange={(e) => setOverrideValue(e.target.value as BehaviourIndicator | '')}
                    aria-label="Override tenant behaviour"
                    className="hig-input w-full"
                  >
                    <option value="">Auto-calculated</option>
                    <option value="Current">Current</option>
                    <option value="Occasional Late Payment">Occasional Late Payment</option>
                    <option value="Repeated Late Payment">Repeated Late Payment</option>
                    <option value="Persistent Arrears">Persistent Arrears</option>
                    <option value="Chronic Delinquency">Chronic Delinquency</option>
                    <option value="Under Review">Under Review</option>
                  </select>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Audit reason..."
                      aria-label="Behaviour override audit reason"
                      className="hig-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        overrideTenantBehaviour(
                          tenant.id,
                          overrideValue || undefined,
                          overrideReason || 'Property Manager review'
                        );
                        setOverrideOpen(false);
                      }}
                      className="hig-btn-primary"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Renew Agreement Inline Form */}
          {showRenewForm && activeAgreement && (
            <form
              onSubmit={handleSubmitRenew}
              className="hig-card-inset p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="hig-subhead font-semibold text-[var(--ink-primary)]">
                  Renew Agreement (Preserves Previous Terms)
                </h4>
                <button
                  type="button"
                  onClick={() => setShowRenewForm(false)}
                  className="min-h-[44px] px-2.5 text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  Cancel
                </button>
              </div>
              {renewError && (
                <p className="text-[12.5px] text-[var(--status-danger-ink)] bg-[var(--status-danger-bg)] px-3 py-2 rounded-xl">
                  {renewError}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    New Rent (₦)
                  </label>
                  <CurrencyInput
                    min={1}
                    value={renewRent}
                    onValueChange={(raw) => setRenewRent(raw)}
                    placeholder="e.g. 4,000,000"
                    required
                  />
                </div>
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    Security Levy (₦)
                  </label>
                  <CurrencyInput
                    min={0}
                    value={renewLevy}
                    onValueChange={(raw) => setRenewLevy(raw)}
                    placeholder="e.g. 4,000"
                  />
                </div>
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    Rent Cycle
                  </label>
                  <select
                    value={renewCycle}
                    onChange={(e) => setRenewCycle(e.target.value as RentCycle)}
                    className="hig-input w-full"
                  >
                    <option value="Yearly">Yearly</option>
                    <option value="Bi-Annual">Bi-Annual</option>
                    <option value="Quarterly">Quarterly</option>
                    <option value="Monthly">Monthly</option>
                  </select>
                </div>
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={renewStart}
                    onChange={(e) => setRenewStart(e.target.value)}
                    className="hig-input w-full font-mono-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={renewEnd}
                    onChange={(e) => setRenewEnd(e.target.value)}
                    className="hig-input w-full font-mono-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block hig-caption font-semibold mb-1.5">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={renewDue}
                    onChange={(e) => setRenewDue(e.target.value)}
                    className="hig-input w-full font-mono-nums"
                    required
                  />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <input
                  type="text"
                  value={renewLabel}
                  onChange={(e) => setRenewLabel(e.target.value)}
                  placeholder="Period label (e.g. 2027/2028 Renewal Rent)"
                  className="hig-input flex-1"
                  required
                />
                <button
                  type="submit"
                  className="hig-btn-primary shrink-0"
                >
                  Confirm Renewal
                </button>
              </div>
            </form>
          )}

          {/* Tenancy Agreements History */}
          <div>
            <h4 className="hig-caption uppercase tracking-[0.04em] font-semibold mb-2.5">
              Tenancy Agreements ({tenantAgreements.length})
            </h4>
            <div className="hig-card divide-y divide-[var(--border-subtle)] overflow-hidden">
              {tenantAgreements.map((ag) => {
                const unit = state.units.find((u) => u.id === ag.unitId);
                const unitCategory = unit
                  ? unit.apartmentCategory || inferApartmentCategoryFromUnitType(unit.type)
                  : undefined;
                return (
                  <div key={ag.id} className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="hig-subhead font-semibold text-[var(--ink-primary)]">
                          {unit?.code} · {unit?.name}
                        </span>
                        {unit && (
                          <StatusBadge
                            label={`${unitCategory} · ${getUnitDisplayType(unit)}`}
                            tone={unitCategory === 'Commercial' ? 'warning' : 'neutral'}
                          />
                        )}
                        <StatusBadge label={ag.status} />
                      </div>
                      <p className="hig-footnote mt-1 tabular-nums">
                        {formatDateShort(ag.startDate)} – {formatDateShort(ag.endDate)} · {ag.rentCycle} · Levy {formatNaira(ag.securityLevy)}
                      </p>
                      {unit?.features && unit.features.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {unit.features.map((feat) => (
                            <span
                              key={feat}
                              className="px-2 py-0.5 rounded-md text-[0.72rem] font-medium bg-[var(--bg-surface-secondary)] text-[var(--ink-secondary)]"
                            >
                              {feat}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[15px] font-semibold font-mono-nums text-[var(--ink-primary)]">
                        {formatNaira(ag.agreedRent)}
                      </span>
                      <span className="block hig-caption">Agreed Rent</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Obligations */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h4 className="hig-caption uppercase tracking-[0.04em] font-semibold">
                Rental Obligations ({tenantObligations.length})
              </h4>
              {activeAgreement && (
                <button
                  type="button"
                  onClick={() => setShowAddCycleForm((v) => !v)}
                  className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg text-[12px] font-semibold text-[var(--accent-ink)] bg-[var(--bg-surface-secondary)] hover:bg-[var(--bg-surface-tertiary)]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Rent Year</span>
                </button>
              )}
            </div>
            {showAddCycleForm && activeAgreement && (
              <div className="mb-3">
                <AddCycleObligationInline
                  agreement={activeAgreement}
                  suggestedYear="2027"
                  onCancel={() => setShowAddCycleForm(false)}
                  onCreated={() => setShowAddCycleForm(false)}
                />
              </div>
            )}
            <div className="hig-card divide-y divide-[var(--border-subtle)] overflow-hidden">
              {tenantObligations.map((co) => {
                const summary = yearSummaries.find((s) => s.obligationId === co.obligation.id);
                const tranches = summary?.tranches ?? [];
                const progressPct = summary?.progressPct ?? 0;

                return (
                  <div key={co.obligation.id} className="p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="hig-subhead font-semibold text-[var(--ink-primary)]">
                            {co.obligation.rentalPeriodLabel}
                          </span>
                          <StatusBadge label={getObligationCategoryLabel(co.obligation)} tone="neutral" />
                          <StatusBadge label={co.settlementPosition} />
                          {co.settlementPosition !== 'Paid / Settled' && (
                            <StatusBadge label={co.dueDatePosition} />
                          )}
                        </div>
                        <p className="hig-footnote mt-1 tabular-nums">
                          Due {formatDateShort(co.obligation.dueDate)} · Paid {formatNaira(co.amountAllocated)} of {formatNaira(co.obligation.originalAmount)} ({progressPct}%)
                          {co.daysPastDue > 0 && ` · ${co.daysPastDue}d past due`}
                        </p>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 flex-wrap">
                        <div className="text-left sm:text-right mr-1">
                          <span className="text-[14px] font-semibold font-mono-nums text-[var(--ink-primary)]">
                            {formatNaira(co.amountOutstanding)}
                          </span>
                          <span className="block hig-caption">Balance</span>
                        </div>
                        {co.amountOutstanding > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setPreselectedTenantForPayment(tenant.id);
                                setPreselectedObligationIdForPayment(co.obligation.id);
                                setOpenRecordPaymentModal(true);
                              }}
                              className="hig-btn-primary !min-h-[36px] !px-3 text-[12px]"
                            >
                              {tranches.length > 0 ? 'Add Tranche' : 'Pay Cycle'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                toggleObligationReview(
                                  co.obligation.id,
                                  !co.obligation.underReview,
                                  co.obligation.underReview
                                    ? 'Cleared dispute/review'
                                    : 'Flagged under review by Property Manager'
                                )
                              }
                              className="hig-btn-secondary !min-h-[36px] px-3 text-[12px]"
                            >
                              {co.obligation.underReview ? 'Clear Review' : 'Flag Review'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Visual settlement progress bar */}
                    {co.obligation.originalAmount > 0 && (
                      <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-secondary)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${progressPct}%`,
                            backgroundColor:
                              progressPct >= 100
                                ? '#34C759'
                                : progressPct > 0
                                ? '#FF9500'
                                : 'transparent',
                          }}
                        />
                      </div>
                    )}

                    {/* Nested Partial Payment Tranches Breakdown */}
                    {tranches.length > 0 && (
                      <div className="rounded-xl bg-[var(--bg-surface-secondary)] p-2.5 space-y-1.5">
                        <span className="block text-[0.72rem] font-semibold uppercase tracking-[0.04em] text-[var(--ink-secondary)]">
                          Payment Tranches Applied ({tranches.length})
                        </span>
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {tranches.map((tr) => (
                            <div
                              key={tr.paymentId}
                              className="py-1.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-[0.78125rem]"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-[var(--ink-primary)] font-mono-nums">
                                  Tranche {tr.trancheNumber}/{tr.totalTranches} · {formatPaymentTimestamp(tr.dateReceived, tr.timeReceived)}
                                </span>
                                <span className="hig-caption block truncate">
                                  {tr.systemRef} · {tr.method}
                                  {tr.bankReference ? ` · Ref: ${tr.bankReference}` : ''}
                                  {tr.notes ? ` · ${tr.notes}` : ''}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className="font-mono-nums font-semibold"
                                  style={{ color: 'var(--status-success-ink)' }}
                                >
                                  {formatNaira(tr.allocatedAmount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setEditingPaymentId(tr.paymentId)}
                                  aria-label={`Edit tranche ${tr.systemRef}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Commitments & Payments */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <h4 className="hig-caption uppercase tracking-[0.04em] font-semibold mb-2">
                Promises to Pay ({tenantCommitments.length})
              </h4>
              {tenantCommitments.length === 0 ? (
                <p className="hig-footnote">No payment commitments recorded.</p>
              ) : (
                <div className="space-y-2">
                  {tenantCommitments.map((ec) => (
                    <div key={ec.commitment.id} className="hig-card p-3.5 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                          {formatNaira(ec.commitment.promisedAmount)}
                        </span>
                        <StatusBadge label={ec.effectiveStatus} />
                      </div>
                      <p className="hig-footnote mt-1">
                        Due {formatDateShort(ec.commitment.extendedUntilDate || ec.commitment.promisedDate)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="hig-caption uppercase tracking-[0.04em] font-semibold mb-2">
                Recent Payments ({tenantPayments.length})
              </h4>
              {paymentActionNotice && (
                <div
                  className="mb-2.5 p-2.5 rounded-xl text-[12px] flex items-start justify-between gap-2 border"
                  style={
                    paymentActionNotice.tone === 'error'
                      ? {
                          backgroundColor: 'var(--status-danger-bg)',
                          borderColor: 'color-mix(in srgb, var(--status-danger-ink) 25%, transparent)',
                          color: 'var(--status-danger-ink)',
                        }
                      : {
                          backgroundColor: 'var(--status-success-bg)',
                          borderColor: 'color-mix(in srgb, var(--status-success-ink) 25%, transparent)',
                          color: 'var(--status-success-ink)',
                        }
                  }
                >
                  <div className="flex items-start gap-1.5 min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{paymentActionNotice.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaymentActionNotice(null)}
                    aria-label="Dismiss payment notice"
                    className="p-0.5 rounded opacity-80 hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {tenantPayments.length === 0 ? (
                <p className="hig-footnote">No payments recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {tenantPayments.map((p) => {
                    const rentYear = getEffectivePaymentRentYear(p, state.obligations);
                    return (
                      <div key={p.id} className="hig-card p-3.5 text-[13px] space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                            {formatNaira(p.amount)}
                          </span>
                          <StatusBadge label={p.status} />
                        </div>
                        <p className="hig-footnote flex items-center gap-1.5 tabular-nums">
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {p.systemRef} · {formatPaymentTimestamp(p.dateReceived, p.timeReceived)}
                          </span>
                        </p>
                        <p className="hig-caption tabular-nums">
                          Year: <strong className="text-[var(--ink-primary)]">{rentYear}</strong>
                          {p.bankReference ? ` · ${p.bankReference}` : ''}
                        </p>
                        {p.status === 'Reversed' && p.reversalReason && (
                          <p
                            className="hig-caption"
                            style={{ color: 'var(--status-danger-ink)' }}
                          >
                            Reversed: {p.reversalReason}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-[var(--border-hairline)]">
                          {p.status === 'Confirmed' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingPaymentId(p.id)}
                                aria-label={`Edit payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg text-[11.5px] font-semibold bg-[var(--bg-surface-secondary)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-tertiary)]"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setReversePaymentId(p.id)}
                                aria-label={`Reverse payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg text-[11.5px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--status-warning-bg)',
                                  color: 'var(--status-warning-ink)',
                                }}
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reverse</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const res = restorePayment(p.id, 'Reversal undone from tenant inspector');
                                if (!res.ok) {
                                  setPaymentActionNotice({
                                    tone: 'error',
                                    text: res.error || 'Could not undo reversal.',
                                  });
                                  return;
                                }
                                const noteParts: string[] = [];
                                if (res.capacityAdjustedWarning) {
                                  noteParts.push(res.capacityAdjustedWarning);
                                }
                                if (res.duplicateWarning) {
                                  noteParts.push('Duplicate bank reference flagged for review.');
                                }
                                setPaymentActionNotice({
                                  tone: 'success',
                                  text:
                                    noteParts.length > 0
                                      ? `Restored ${p.systemRef}. ${noteParts.join(' ')}`
                                      : `Restored ${p.systemRef} back to Confirmed.`,
                                });
                              }}
                              aria-label={`Undo reversal for ${p.systemRef}`}
                              className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg text-[11.5px] font-semibold"
                              style={{
                                backgroundColor: 'var(--status-success-bg)',
                                color: 'var(--status-success-ink)',
                              }}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Undo Reversal</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeletePaymentId(p.id)}
                            aria-label={`Delete payment ${p.systemRef}`}
                            className="inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg text-[11.5px] font-semibold"
                            style={{
                              backgroundColor: 'var(--status-danger-bg)',
                              color: 'var(--status-danger-ink)',
                            }}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <EditTenantModal
        tenantId={showEditModal ? tenant.id : null}
        onClose={() => setShowEditModal(false)}
      />
      <DeleteTenantConfirmModal
        tenantId={showDeleteModal ? tenant.id : null}
        onClose={() => setShowDeleteModal(false)}
      />
      <ReversePaymentModal
        paymentId={reversePaymentId}
        onClose={() => setReversePaymentId(null)}
        onSuccess={(msg) => setPaymentActionNotice({ tone: 'success', text: msg })}
      />
      <DeletePaymentConfirmModal
        paymentId={deletePaymentId}
        onClose={() => setDeletePaymentId(null)}
        onDeleted={({ systemRef, reregister }) => {
          if (!reregister) {
            setPaymentActionNotice({
              tone: 'success',
              text: `Deleted ${systemRef} and restored affected obligation balances.`,
            });
          }
        }}
      />
    </div>
  );
}

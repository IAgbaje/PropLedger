import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pencil, RotateCcw, Trash2, Undo2, X } from 'lucide-react';
import { useRentalStore } from '../context/RentalStore';
import { exportFilteredCsv } from '../utils/csvExport';
import { formatDateShort, formatNaira, formatPaymentTimestamp, formatTenantName } from '../utils/format';
import {
  getEffectivePaymentRentYear,
  getObligationCategoryLabel,
  getObligationTranches,
} from '../utils/paymentReconciliation';
import { DeletePaymentConfirmModal, ReversePaymentModal } from './PaymentLifecycleModals';
import { StatusBadge } from './StatusBadge';
import { ExportCsvButton, SearchInput } from './TableToolbarControls';

export function PaymentsView() {
  const {
    state,
    computedObligations,
    effectiveReceipts,
    setOpenRecordPaymentModal,
    setPreselectedTenantForPayment,
    setPreselectedObligationIdForPayment,
    setSelectedTenantIdForDrawer,
    setEditingPaymentId,
    restorePayment,
  } = useRentalStore();

  const [statusFilter, setStatusFilter] = useState<'All' | 'Confirmed' | 'Reversed' | 'Duplicate'>('All');
  const [yearFilter, setYearFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [reversingPaymentId, setReversingPaymentId] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const p of state.payments) {
      const label = getEffectivePaymentRentYear(p, state.obligations);
      for (const token of label.split(',').map((s) => s.trim())) {
        if (token) years.add(token);
      }
    }
    return Array.from(years).sort();
  }, [state.payments, state.obligations]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.payments.filter((p) => {
      if (statusFilter === 'Confirmed' && p.status !== 'Confirmed') return false;
      if (statusFilter === 'Reversed' && p.status !== 'Reversed') return false;
      if (statusFilter === 'Duplicate' && !p.duplicateFlag) return false;

      const rentYear = getEffectivePaymentRentYear(p, state.obligations);
      if (yearFilter !== 'All') {
        const tokens = rentYear.split(',').map((s) => s.trim());
        if (!tokens.includes(yearFilter)) return false;
      }

      if (q) {
        const tenant = state.tenants.find((t) => t.id === p.tenantId);
        const unit = state.units.find((u) => u.id === p.unitId);
        const text = `${p.systemRef} ${p.bankReference} ${p.method} ${rentYear} ${p.notes} ${p.timeReceived || ''} ${formatTenantName(tenant)} ${tenant?.alias || ''} ${unit?.code} ${unit?.name}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [state.payments, state.tenants, state.units, state.obligations, statusFilter, yearFilter, search]);

  const handleExportPaymentsCsv = () => {
    exportFilteredCsv(
      `propledger-payments-${state.referenceDate}.csv`,
      [
        'System Ref',
        'Date Received',
        'Time Received',
        'Rent Year Covered',
        'Tenant Name',
        'Unit Code',
        'Unit Name',
        'Payment Method',
        'Bank Reference',
        'Allocated Periods',
        'Bank Description / Notes',
        'Receipt Status',
        'Official Receipt No',
        'Amount (NGN)',
        'Unapplied Credit (NGN)',
        'Status',
        'Reversal Reason',
      ],
      filteredPayments.map((p) => {
        const tenant = state.tenants.find((t) => t.id === p.tenantId);
        const unit = state.units.find((u) => u.id === p.unitId);
        const receipt = effectiveReceipts.find((r) => r.paymentId === p.id);
        const rentYear = getEffectivePaymentRentYear(p, state.obligations);
        const allocatedDesc =
          p.allocations.length === 0
            ? 'Unapplied credit'
            : p.allocations
                .map((a) => {
                  const ob = state.obligations.find((o) => o.id === a.obligationId);
                  return `${ob?.rentalPeriodLabel || a.obligationId}: ${a.amount}`;
                })
                .join('; ');
        return [
          p.systemRef,
          p.dateReceived,
          p.timeReceived || '',
          rentYear,
          tenant ? formatTenantName(tenant) : '',
          unit?.code || '',
          unit?.name || '',
          p.method,
          p.bankReference || '',
          allocatedDesc,
          p.notes || '',
          receipt?.status || '',
          receipt?.officialReceiptNumber || '',
          p.amount,
          p.unappliedAmount,
          p.status,
          p.reversalReason || '',
        ];
      })
    );
  };

  const totalConfirmed = state.payments
    .filter((p) => p.status === 'Confirmed')
    .reduce((s, p) => s + p.amount, 0);

  const handleRestorePayment = (paymentId: string, systemRef: string) => {
    const res = restorePayment(paymentId, 'Reversal undone from Payments & Allocations Ledger');
    if (!res.ok) {
      setActionFeedback({
        tone: 'error',
        text: res.error || 'Could not restore reversed payment.',
      });
      return;
    }
    if (res.capacityAdjustedWarning) {
      setActionFeedback({
        tone: 'warning',
        text: `Restored ${systemRef} to Confirmed. ${res.capacityAdjustedWarning}`,
      });
    } else {
      setActionFeedback({
        tone: 'success',
        text: `Restored ${systemRef} back to Confirmed. Obligation balances and commission updated.`,
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="hig-title-1">Payments &amp; Allocations Ledger</h1>
          <p className="hig-subhead mt-1">
            Confirmed collections total{' '}
            <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
              {formatNaira(totalConfirmed)}
            </span>{' '}
            · Edit, reverse, undo reversal, or delete mistaken entries for clean reconciliation.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setPreselectedTenantForPayment(null);
            setPreselectedObligationIdForPayment(null);
            setOpenRecordPaymentModal(true);
          }}
          className="hig-btn-primary whitespace-nowrap shrink-0"
        >
          Record Confirmed Payment
        </button>
      </div>

      {actionFeedback && (
        <div
          role="status"
          className="p-4 rounded-2xl text-[0.875rem] flex items-center justify-between gap-3 border"
          style={{
            backgroundColor:
              actionFeedback.tone === 'error'
                ? 'var(--status-danger-bg)'
                : actionFeedback.tone === 'warning'
                ? 'var(--status-warning-bg)'
                : 'var(--status-success-bg)',
            borderColor:
              actionFeedback.tone === 'error'
                ? 'color-mix(in srgb, var(--status-danger-ink) 25%, transparent)'
                : actionFeedback.tone === 'warning'
                ? 'color-mix(in srgb, var(--status-warning-ink) 25%, transparent)'
                : 'color-mix(in srgb, var(--status-success-ink) 25%, transparent)',
            color:
              actionFeedback.tone === 'error'
                ? 'var(--status-danger-ink)'
                : actionFeedback.tone === 'warning'
                ? 'var(--status-warning-ink)'
                : 'var(--status-success-ink)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {actionFeedback.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss payment status message"
            className="hig-touch-icon !min-h-[32px] !min-w-[32px] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="hig-segmented w-fit">
            {(['All', 'Confirmed', 'Reversed', 'Duplicate'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                data-active={statusFilter === tab}
                onClick={() => setStatusFilter(tab)}
                className="hig-segmented-item"
              >
                {tab}
              </button>
            ))}
          </div>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            aria-label="Filter payments by rent year"
            className="hig-input min-h-[44px] w-auto font-mono-nums text-[0.8125rem]"
          >
            <option value="All">All Rent Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Cycle: {yr}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search tenant, unit, ref, year..."
            ariaLabel="Search payments by unit number, tenant name, reference, rent year, or description"
            className="w-full sm:w-72"
          />
          <ExportCsvButton
            onClick={handleExportPaymentsCsv}
            disabled={filteredPayments.length === 0}
            count={filteredPayments.length}
          />
        </div>
      </div>

      {/* Mobile Stacked Cards (< md) */}
      <div className="md:hidden space-y-3">
        {filteredPayments.length === 0 ? (
          <div className="hig-card p-8 text-center hig-footnote">
            No payment records match your filter.
          </div>
        ) : (
          filteredPayments.map((p) => {
            const tenant = state.tenants.find((t) => t.id === p.tenantId);
            const unit = state.units.find((u) => u.id === p.unitId);
            const receipt = effectiveReceipts.find((r) => r.paymentId === p.id);
            const rentYear = getEffectivePaymentRentYear(p, state.obligations);

            return (
              <div key={p.id} className="hig-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => tenant && setSelectedTenantIdForDrawer(tenant.id)}
                    className="text-left min-w-0 min-h-[44px]"
                  >
                    <span className="font-semibold text-[1rem] text-[var(--ink-primary)] block truncate">
                      {formatTenantName(tenant)}
                    </span>
                    <span className="hig-caption block truncate">
                      {unit?.code} · {unit?.name} · {p.systemRef}
                    </span>
                  </button>
                  <div className="text-right shrink-0">
                    <span className="font-mono-nums font-bold text-[1rem] text-[var(--ink-primary)] block">
                      {formatNaira(p.amount)}
                    </span>
                    <span className="hig-caption tabular-nums block">
                      {formatPaymentTimestamp(p.dateReceived, p.timeReceived)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <StatusBadge label={p.status} />
                  {receipt && <StatusBadge label={receipt.status} />}
                  <span className="hig-caption font-medium text-[var(--ink-primary)]">
                    Rent Year: {rentYear}
                  </span>
                  <span className="hig-caption">
                    · {p.method} {p.bankReference ? `· ${p.bankReference}` : ''}
                  </span>
                </div>

                <div className="hig-caption space-y-1">
                  {p.allocations.length === 0 ? (
                    <span style={{ color: 'var(--status-warning-ink)' }}>Unapplied credit</span>
                  ) : (
                    p.allocations.map((a) => {
                      const co = computedObligations.find((o) => o.obligation.id === a.obligationId);
                      const ob = co?.obligation || state.obligations.find((o) => o.id === a.obligationId);
                      const tranches = ob
                        ? getObligationTranches(ob.id, state.payments, state.obligations)
                        : [];
                      const tr = tranches.find((t) => t.paymentId === p.id);
                      const pct =
                        co && co.obligation.originalAmount > 0
                          ? Math.min(100, Math.round((co.amountAllocated / co.obligation.originalAmount) * 100))
                          : 0;
                      return (
                        <div key={a.obligationId} className="tabular-nums">
                          <span>
                            {ob ? `${getObligationCategoryLabel(ob)} · ${ob.rentalPeriodLabel}` : 'Obligation'}:{' '}
                            {formatNaira(a.amount)}
                          </span>
                          {co && (
                            <span className="block text-[0.72rem] text-[var(--ink-tertiary)]">
                              {tr && tr.totalTranches > 1
                                ? `Tranche ${tr.trancheNumber} of ${tr.totalTranches} · `
                                : ''}
                              {co.settlementPosition} ({pct}%) · Due {formatDateShort(co.obligation.dueDate)}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                  {p.notes && (
                    <p className="pt-1 text-[var(--ink-tertiary)] line-clamp-2">{p.notes}</p>
                  )}
                </div>

                {p.status === 'Confirmed' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingPaymentId(p.id)}
                      className="hig-btn-secondary flex-1"
                    >
                      <Pencil className="w-4 h-4" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReversingPaymentId(p.id)}
                      className="hig-btn-secondary flex-1 !text-[var(--status-warning-ink)]"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Reverse</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingPaymentId(p.id)}
                      aria-label={`Delete payment ${p.systemRef}`}
                      className="hig-btn-secondary !text-[var(--status-danger-ink)]"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleRestorePayment(p.id, p.systemRef)}
                      className="hig-btn-secondary flex-1 !text-[var(--accent-ink)]"
                    >
                      <Undo2 className="w-4 h-4" />
                      <span>Undo Reversal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingPaymentId(p.id)}
                      aria-label={`Delete payment ${p.systemRef}`}
                      className="hig-btn-secondary flex-1 !text-[var(--status-danger-ink)]"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Ledger Table (>= md) */}
      <div className="hidden md:block hig-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className="border-b hig-caption uppercase tracking-[0.03em]"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <th className="py-3 px-3">Ref &amp; Date/Time</th>
                <th className="py-3 px-2.5">Tenant &amp; Unit</th>
                <th className="py-3 px-2.5">Method &amp; Bank Ref</th>
                <th className="py-3 px-2.5">Rent Year &amp; Allocated To</th>
                <th className="py-3 px-2.5">Receipt</th>
                <th className="py-3 px-2.5 text-right">Amount</th>
                <th className="py-3 px-3 text-right">Status / Action</th>
              </tr>
            </thead>
            <tbody
              className="divide-y text-[0.875rem]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center hig-footnote">
                    No payment records match your filter.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((p) => {
                  const tenant = state.tenants.find((t) => t.id === p.tenantId);
                  const unit = state.units.find((u) => u.id === p.unitId);
                  const receipt = effectiveReceipts.find((r) => r.paymentId === p.id);
                  const rentYear = getEffectivePaymentRentYear(p, state.obligations);

                  return (
                    <tr key={p.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-mono-nums font-semibold text-[var(--ink-primary)] block">
                          {p.systemRef}
                        </span>
                        <span className="hig-caption tabular-nums block">
                          {formatPaymentTimestamp(p.dateReceived, p.timeReceived)}
                        </span>
                        {p.lastEditedAt && (
                          <span className="text-[11px] text-[var(--accent-ink)] font-medium">
                            Reconciled
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 max-w-[170px]">
                        <button
                          type="button"
                          onClick={() => tenant && setSelectedTenantIdForDrawer(tenant.id)}
                          className="text-left hover:underline min-h-[44px] flex flex-col justify-center"
                        >
                          <span className="font-medium text-[var(--ink-primary)] block truncate max-w-[155px]">
                            {formatTenantName(tenant)}
                          </span>
                          <span className="hig-caption truncate max-w-[155px]">
                            {unit?.code} · {unit?.name}
                          </span>
                        </button>
                      </td>
                      <td className="py-3 px-2.5 max-w-[150px]">
                        <span className="text-[var(--ink-primary)] block">{p.method}</span>
                        <span className="hig-caption font-mono-nums flex items-center gap-1 truncate">
                          <span className="truncate">{p.bankReference || 'No ref'}</span>
                          {p.duplicateFlag && (
                            <span
                              title="Duplicate reference flagged"
                              className="inline-flex items-center shrink-0"
                              style={{ color: 'var(--status-warning-ink)' }}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-2.5 hig-caption text-[var(--ink-secondary)] max-w-[230px]">
                        <span className="font-mono-nums font-semibold text-[var(--ink-primary)] block">
                          Year: {rentYear}
                        </span>
                        {p.allocations.length === 0 ? (
                          <span style={{ color: 'var(--status-warning-ink)' }}>Unapplied credit</span>
                        ) : (
                          p.allocations.map((a) => {
                            const co = computedObligations.find((o) => o.obligation.id === a.obligationId);
                            const ob = co?.obligation || state.obligations.find((o) => o.id === a.obligationId);
                            const tranches = ob
                              ? getObligationTranches(ob.id, state.payments, state.obligations)
                              : [];
                            const tr = tranches.find((t) => t.paymentId === p.id);
                            const pct =
                              co && co.obligation.originalAmount > 0
                                ? Math.min(100, Math.round((co.amountAllocated / co.obligation.originalAmount) * 100))
                                : 0;
                            return (
                              <div key={a.obligationId} className="tabular-nums space-y-0.5">
                                <div>
                                  {ob ? `${getObligationCategoryLabel(ob)} · ${ob.rentalPeriodLabel}` : 'Obligation'}:{' '}
                                  {formatNaira(a.amount)}
                                </div>
                                {co && (
                                  <div className="text-[11px] text-[var(--ink-tertiary)]">
                                    {tr && tr.totalTranches > 1
                                      ? `Tranche ${tr.trancheNumber}/${tr.totalTranches} · `
                                      : ''}
                                    {co.settlementPosition} ({pct}%) · Due {formatDateShort(co.obligation.dueDate)}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                        {p.notes && (
                          <span
                            title={p.notes}
                            className="block text-[11.5px] text-[var(--ink-tertiary)] truncate mt-0.5"
                          >
                            {p.notes}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        {receipt ? (
                          <div>
                            <StatusBadge label={receipt.status} />
                            {receipt.officialReceiptNumber && (
                              <span className="block hig-caption font-mono-nums mt-0.5">
                                #{receipt.officialReceiptNumber}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="hig-caption">—</span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <span className="font-mono-nums font-semibold text-[var(--ink-primary)] block">
                          {formatNaira(p.amount)}
                        </span>
                        {p.unappliedAmount > 0 && (
                          <span
                            className="block text-[11.5px] font-mono-nums mt-0.5"
                            style={{ color: 'var(--status-warning-ink)' }}
                          >
                            Unapplied {formatNaira(p.unappliedAmount)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <StatusBadge label={p.status} />
                          {p.status === 'Confirmed' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingPaymentId(p.id)}
                                aria-label={`Edit payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-xl text-[0.8125rem] font-semibold bg-[var(--bg-surface-secondary)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-tertiary)] transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setReversingPaymentId(p.id)}
                                aria-label={`Reverse payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-xl text-[0.8125rem] font-semibold transition-opacity hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--status-warning-bg)',
                                  color: 'var(--status-warning-ink)',
                                }}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Reverse</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPaymentId(p.id)}
                                aria-label={`Delete payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-xl text-[0.8125rem] font-semibold transition-opacity hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--status-danger-bg)',
                                  color: 'var(--status-danger-ink)',
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRestorePayment(p.id, p.systemRef)}
                                aria-label={`Undo reversal for ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-xl text-[0.8125rem] font-semibold transition-opacity hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--status-info-bg)',
                                  color: 'var(--status-info-ink)',
                                }}
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                <span>Undo Reversal</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPaymentId(p.id)}
                                aria-label={`Delete payment ${p.systemRef}`}
                                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-xl text-[0.8125rem] font-semibold transition-opacity hover:opacity-85"
                                style={{
                                  backgroundColor: 'var(--status-danger-bg)',
                                  color: 'var(--status-danger-ink)',
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                        {p.reversalReason && (
                          <span
                            className="block text-[0.75rem] mt-1 max-w-[200px] ml-auto truncate"
                            style={{ color: 'var(--status-danger-ink)' }}
                          >
                            {p.reversalReason}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReversePaymentModal
        paymentId={reversingPaymentId}
        onClose={() => setReversingPaymentId(null)}
        onSuccess={(message) => setActionFeedback({ tone: 'warning', text: message })}
      />

      <DeletePaymentConfirmModal
        paymentId={deletingPaymentId}
        onClose={() => setDeletingPaymentId(null)}
        onDeleted={({ systemRef, reregister }) =>
          setActionFeedback({
            tone: 'success',
            text: reregister
              ? `Deleted ${systemRef} and restored balances — complete the new payment form to re-register.`
              : `Deleted ${systemRef}, restored obligation balances, and removed linked receipt/commission records.`,
          })
        }
      />
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, RotateCcw, Trash2, X } from 'lucide-react';
import { useRentalStore } from '../context/RentalStore';
import { formatDateShort, formatNaira } from '../utils/format';
import { getPaymentImpactSummary } from '../utils/paymentReconciliation';

export function ReversePaymentModal({
  paymentId,
  onClose,
  onSuccess,
}: {
  paymentId: string | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const { state, reversePayment } = useRentalStore();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setReason('');
    setError('');
  }, [paymentId]);

  if (!paymentId) return null;
  const payment = state.payments.find((p) => p.id === paymentId);
  if (!payment) return null;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = reversePayment(payment.id, reason);
    if (!res.ok) {
      setError(res.error || 'Unable to reverse payment.');
      return;
    }
    onSuccess?.(
      `Reversed ${payment.systemRef} (${formatNaira(payment.amount)}). You can undo this reversal or delete the record anytime.`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/45 backdrop-blur-[6px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reverse-payment-modal-title"
    >
      <div
        className="w-full max-w-md hig-card p-6 space-y-4"
        style={{ boxShadow: 'var(--shadow-sheet)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="reverse-payment-modal-title" className="hig-headline">
              Reverse Confirmed Payment
            </h3>
            <p className="hig-caption font-mono-nums mt-0.5">
              {payment.systemRef} · {formatNaira(payment.amount)} · {formatDateShort(payment.dateReceived)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hig-touch-icon !min-h-[36px] !min-w-[36px]"
            aria-label="Close reversal modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="hig-subhead">
          Reversing keeps an audit-marked record in the ledger, restores affected obligation balances, creates a negative lawyer commission adjustment, and flags the linked receipt for correction. You can undo this later if needed.
        </p>

        {error && (
          <div
            className="p-3 rounded-xl text-[0.8125rem] flex items-center gap-2"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              color: 'var(--status-danger-ink)',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleConfirm} className="space-y-4">
          <div>
            <label htmlFor="rev-reason-input" className="block hig-caption mb-1.5">
              Mandatory Reversal Reason
            </label>
            <textarea
              id="rev-reason-input"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Cheque returned unpaid / duplicate transfer entry"
              className="hig-input w-full"
              required
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="hig-btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-[#FF3B30] text-white text-[0.875rem] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 active:scale-[0.98] transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Confirm Reversal</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeletePaymentConfirmModal({
  paymentId,
  onClose,
  onDeleted,
}: {
  paymentId: string | null;
  onClose: () => void;
  onDeleted?: (info: { systemRef: string; tenantId: string; reregister: boolean }) => void;
}) {
  const {
    state,
    deletePayment,
    setPreselectedTenantForPayment,
    setPreselectedObligationIdForPayment,
    setOpenRecordPaymentModal,
  } = useRentalStore();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setReason('');
    setError('');
  }, [paymentId]);

  if (!paymentId) return null;
  const impact = getPaymentImpactSummary(state, paymentId);
  if (!impact.found || !impact.payment) return null;
  const payment = impact.payment;

  const executeDelete = (reregister: boolean) => {
    setError('');
    const targetTenantId = payment.tenantId;
    const firstObId = payment.allocations[0]?.obligationId || null;
    const sysRef = payment.systemRef;

    const res = deletePayment(
      payment.id,
      reason.trim() ||
        (reregister
          ? 'Deleted mistaken entry to re-register corrected payment'
          : 'Mistaken payment record deleted')
    );
    if (!res.ok) {
      setError(res.error || 'Could not delete payment record.');
      return;
    }

    onClose();
    if (reregister) {
      setPreselectedTenantForPayment(targetTenantId);
      setPreselectedObligationIdForPayment(firstObId);
      setOpenRecordPaymentModal(true);
    }
    onDeleted?.({ systemRef: sysRef, tenantId: targetTenantId, reregister });
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/45 backdrop-blur-[6px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-payment-modal-title"
    >
      <div
        className="w-full max-w-lg hig-card p-6 space-y-4 max-h-[92vh] overflow-y-auto"
        style={{ boxShadow: 'var(--shadow-sheet)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                color: 'var(--status-danger-ink)',
              }}
            >
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 id="delete-payment-modal-title" className="hig-headline">
                Delete Payment Record
              </h3>
              <p className="hig-caption font-mono-nums mt-0.5">
                {payment.systemRef} · {impact.tenantName} ({impact.unitCode}) ·{' '}
                {formatNaira(payment.amount)} on {formatDateShort(payment.dateReceived)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hig-touch-icon !min-h-[36px] !min-w-[36px]"
            aria-label="Close delete payment modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="hig-subhead">
          Permanently removes this payment so you can re-register a clean entry without reconciliation clutter. An immutable{' '}
          <strong className="text-[var(--ink-primary)]">Payment Deleted</strong> entry stays in the Audit Log.
        </p>

        <div className="hig-card-inset p-3.5 space-y-2 text-[0.8125rem]">
          <p className="font-semibold text-[var(--ink-primary)]">Reconciliation Impact Preview</p>
          {impact.obligationRestorations.length > 0 ? (
            <ul className="space-y-1 text-[var(--ink-secondary)]">
              {impact.obligationRestorations.map((item) => (
                <li key={item.obligationId} className="flex items-center justify-between gap-2">
                  <span>Balance restored on {item.label}:</span>
                  <span className="font-mono-nums font-semibold text-[var(--ink-primary)]">
                    +{formatNaira(item.amount)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hig-caption">
              {payment.status === 'Reversed'
                ? 'Already reversed — obligation balances are already open.'
                : 'Unapplied payment — no obligation balances are affected.'}
            </p>
          )}

          {impact.linkedReceipt && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
              <span className="text-[var(--ink-secondary)]">Linked receipt request:</span>
              <span className="font-mono-nums font-medium text-[var(--ink-primary)]">
                {impact.linkedReceipt.status}
                {impact.linkedReceipt.officialReceiptNumber
                  ? ` (#${impact.linkedReceipt.officialReceiptNumber})`
                  : ''}{' '}
                → Removed
              </span>
            </div>
          )}

          {Math.abs(impact.commissionAccrued) >= 0.01 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--ink-secondary)]">Lawyer commission accrued:</span>
              <span className="font-mono-nums font-medium text-[var(--ink-primary)]">
                -{formatNaira(impact.commissionAccrued)} removed
              </span>
            </div>
          )}
        </div>

        {impact.linkedReceipt?.status === 'Issued' && (
          <div
            className="p-3 rounded-xl text-[0.8125rem] flex items-start gap-2"
            style={{
              backgroundColor: 'var(--status-warning-bg)',
              color: 'var(--status-warning-ink)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Official receipt #{impact.linkedReceipt.officialReceiptNumber} was already issued for this payment. Remember to void or replace that physical/PDF receipt with your issuer.
            </span>
          </div>
        )}

        {impact.commissionPayoutExceedsRemaining && (
          <div
            className="p-3 rounded-xl text-[0.8125rem] flex items-start gap-2"
            style={{
              backgroundColor: 'var(--status-warning-bg)',
              color: 'var(--status-warning-ink)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Note: Lawyer commission payouts already recorded ({formatNaira(impact.commissionAlreadyPaid)}) exceed the remaining accrued commission ({formatNaira(Math.max(0, impact.commissionRemainingAfterDelete))}) after deleting this payment.
            </span>
          </div>
        )}

        {error && (
          <div
            className="p-3 rounded-xl text-[0.8125rem] flex items-center gap-2"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              color: 'var(--status-danger-ink)',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="delete-payment-reason" className="block hig-caption mb-1.5">
            Reason for Deletion (Optional Audit Note)
          </label>
          <input
            id="delete-payment-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong tenant or wrong year selected — re-registering"
            className="hig-input w-full"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <button type="button" onClick={onClose} className="hig-btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => executeDelete(false)}
            className="min-h-[44px] px-4 rounded-xl text-[0.875rem] font-semibold inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              color: 'var(--status-danger-ink)',
            }}
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete Only</span>
          </button>
          <button
            type="button"
            onClick={() => executeDelete(true)}
            className="min-h-[44px] px-4 rounded-xl bg-[#FF3B30] text-white text-[0.875rem] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 active:scale-[0.98] transition-all"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete &amp; Re-Register</span>
          </button>
        </div>
      </div>
    </div>
  );
}

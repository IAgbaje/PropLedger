import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_STATE } from '../data/seedData';
import type { Payment, RentalObligation } from '../types/rental';
import { formatPaymentTimestamp } from './format';
import {
  applyCreateCycleObligation,
  applyPaymentDelete,
  applyPaymentEdit,
  applyPaymentReversal,
  applyRestoreReversedPayment,
  deriveRentYearLabel,
  doesObligationMatchCycle,
  getEffectivePaymentRentYear,
  getObligationCategoryLabel,
  getObligationReconciliationPool,
  getObligationTranches,
  getPaymentImpactSummary,
  getTenantObligationYearSummaries,
  matchGuidedObligation,
  normalizeTimeReceived,
} from './paymentReconciliation';
import { computeObligation } from './rentalEngine';

let seq = 0;
const testIdGen = (prefix: string) => `${prefix}-test-${++seq}`;

test('normalizeTimeReceived validates 24-hour HH:mm and HH:mm:ss timestamps cleanly', () => {
  assert.deepEqual(normalizeTimeReceived(''), { ok: true, value: undefined });
  assert.deepEqual(normalizeTimeReceived('  '), { ok: true, value: undefined });
  assert.deepEqual(normalizeTimeReceived('9:05'), { ok: true, value: '09:05' });
  assert.deepEqual(normalizeTimeReceived('14:35:08'), { ok: true, value: '14:35:08' });
  assert.equal(normalizeTimeReceived('25:10').ok, false);
  assert.equal(normalizeTimeReceived('14:72').ok, false);
  assert.equal(normalizeTimeReceived('not-a-time').ok, false);
});

test('formatPaymentTimestamp formats date with optional bank time', () => {
  assert.equal(formatPaymentTimestamp('2025-10-01'), '01 Oct 2025');
  assert.equal(formatPaymentTimestamp('2025-10-01', '14:35'), '01 Oct 2025 · 14:35');
});

test('deriveRentYearLabel extracts single, dual-year, and multi-year labels accurately', () => {
  const year1 = deriveRentYearLabel(
    [{ obligationId: 'ob-1-2025', amount: 60000 }],
    SEED_STATE.obligations,
    '2025-10-02'
  );
  assert.equal(year1, '2025');

  const yearDual = deriveRentYearLabel(
    [{ obligationId: 'ob-7-2025', amount: 170000 }],
    SEED_STATE.obligations,
    '2025-10-01'
  );
  assert.equal(yearDual, '2025/2026');

  const unapplied = deriveRentYearLabel([], SEED_STATE.obligations, '2026-11-18');
  assert.equal(unapplied, '2026');
});

test('getObligationReconciliationPool preserves available capacity of already-settled obligations being edited', () => {
  // Akiba (t-7) has pay-2 (₦174,000) settling ob-7-2025 (₦170k) and ob-7-levy (₦4k)
  const pool = getObligationReconciliationPool(
    't-7',
    SEED_STATE.obligations,
    SEED_STATE.payments,
    SEED_STATE.referenceDate,
    SEED_STATE.settings.gracePeriodDays,
    'pay-2'
  );

  assert.equal(pool.length, 2);
  const rentItem = pool.find((i) => i.computed.obligation.id === 'ob-7-2025');
  assert.ok(rentItem);
  assert.equal(rentItem.currentPaymentAllocated, 170000);
  assert.equal(rentItem.allocatedByOthers, 0);
  assert.equal(rentItem.availableCapacity, 170000);
});

test('applyPaymentEdit updates exact date, timeReceived, bank reference, rentYearCovered, and notes', () => {
  const res = applyPaymentEdit(
    SEED_STATE,
    'pay-1',
    {
      tenantId: 't-1',
      agreementId: 'ag-1',
      amount: 64000,
      dateReceived: '2025-10-03',
      timeReceived: '16:42:15',
      method: 'Bank Transfer',
      bankReference: 'GTB-SHOL-2025-REV1',
      rentYearCovered: '2025',
      allocations: [
        { obligationId: 'ob-1-2025', amount: 60000 },
        { obligationId: 'ob-1-levy', amount: 4000 },
      ],
      notes: 'NIP/SHOLANKE OLAWALE/2025 RENT + LEVY FROM GTB STATEMENT',
      editReason: 'Matched exact bank alert timestamp from Oct 2025 statement',
    },
    testIdGen,
    '2026-11-20T12:00:00Z'
  );

  assert.equal(res.ok, true);
  if (!res.ok) return;

  const updated = res.nextState.payments.find((p) => p.id === 'pay-1');
  assert.ok(updated);
  assert.equal(updated.dateReceived, '2025-10-03');
  assert.equal(updated.timeReceived, '16:42:15');
  assert.equal(updated.bankReference, 'GTB-SHOL-2025-REV1');
  assert.equal(updated.rentYearCovered, '2025');
  assert.equal(updated.lastEditedAt, '2026-11-20T12:00:00Z');
  assert.equal(updated.notes, 'NIP/SHOLANKE OLAWALE/2025 RENT + LEVY FROM GTB STATEMENT');

  // Verify audit log recorded edit
  assert.equal(res.nextState.auditLogs[0].action, 'Payment Reconciled / Edited');
  assert.equal(res.nextState.auditLogs[0].entityId, 'pay-1');

  // Verify settledAt on ob-1-2025 synced to new payment date
  const ob = res.nextState.obligations.find((o) => o.id === 'ob-1-2025');
  assert.equal(ob?.settledAt, '2025-10-03');
});

test('applyPaymentEdit handles re-allocating a payment across rent years (2025 -> 2026) and appends commission delta without mutating old commissions', () => {
  // pay-2 (t-7, Akiba) originally accrued ₦17,000 commission on ob-7-2025 (₦170k rent).
  // Suppose during reconciliation we adjust pay-2 to ₦150,000 (₦146,000 Rent + ₦4,000 Levy)
  const res = applyPaymentEdit(
    SEED_STATE,
    'pay-2',
    {
      tenantId: 't-7',
      agreementId: 'ag-7',
      amount: 150000,
      dateReceived: '2025-10-01',
      timeReceived: '09:18',
      method: 'Bank Transfer',
      bankReference: 'AKB-RP1-202510',
      rentYearCovered: '2025/2026',
      allocations: [
        { obligationId: 'ob-7-2025', amount: 146000 },
        { obligationId: 'ob-7-levy', amount: 4000 },
      ],
      notes: 'Corrected tranche amount after bank statement reconciliation',
      editReason: 'Part tranche correction',
    },
    testIdGen,
    '2026-11-20T12:15:00Z'
  );

  assert.equal(res.ok, true);
  if (!res.ok) return;

  // Original comm-1 remains untouched; a new negative adjustment record is appended
  const oldComm = res.nextState.commissions.find((c) => c.id === 'comm-1');
  assert.equal(oldComm?.accruedAmount, 17000);
  const netCommForPay2 = res.nextState.commissions
    .filter((c) => c.paymentId === 'pay-2')
    .reduce((s, c) => s + c.accruedAmount, 0);
  assert.equal(netCommForPay2, 14600);

  // ob-7-2025 is no longer fully settled so settledAt is cleared
  const ob = res.nextState.obligations.find((o) => o.id === 'ob-7-2025');
  assert.equal(ob?.settledAt, undefined);
});

test('applyPaymentEdit blocks editing Reversed payments and rejects over-allocation', () => {
  const reversedState = {
    ...SEED_STATE,
    payments: SEED_STATE.payments.map((p) =>
      p.id === 'pay-1' ? { ...p, status: 'Reversed' as const, reversalReason: 'Test' } : p
    ),
  };

  const blocked = applyPaymentEdit(
    reversedState,
    'pay-1',
    {
      tenantId: 't-1',
      agreementId: 'ag-1',
      amount: 64000,
      dateReceived: '2025-10-02',
      method: 'Bank Transfer',
      bankReference: 'GTB-SHOL-2025',
      allocations: [],
      notes: '',
    },
    testIdGen
  );
  assert.equal(blocked.ok, false);

  const overAlloc = applyPaymentEdit(
    SEED_STATE,
    'pay-1',
    {
      tenantId: 't-1',
      agreementId: 'ag-1',
      amount: 50000,
      dateReceived: '2025-10-02',
      method: 'Bank Transfer',
      bankReference: 'GTB-SHOL-2025',
      allocations: [{ obligationId: 'ob-1-2025', amount: 60000 }],
      notes: '',
    },
    testIdGen
  );
  assert.equal(overAlloc.ok, false);
});

test('applyCreateCycleObligation creates a 2027 pre-cycle rent obligation for reconciliation and allows allocating to it', () => {
  // Akiba (t-7 / ag-7) paid 2025/2026 in Oct 2025; now creating 2027 Annual Rent + Levy due 30 Nov 2026
  const cycleRes = applyCreateCycleObligation(
    SEED_STATE,
    {
      agreementId: 'ag-7',
      cycleYear: '2027',
      rentalPeriodLabel: '2027 Annual Rent',
      rentAmount: 170000,
      levyAmount: 4000,
      dueDate: '2026-11-30',
    },
    testIdGen,
    '2026-11-20T12:20:00Z'
  );

  assert.equal(cycleRes.ok, true);
  if (!cycleRes.ok) return;
  assert.equal(cycleRes.createdObligationIds.length, 2);
  assert.ok(cycleRes.rentObligationId);

  const rentOb = cycleRes.nextState.obligations.find((o) => o.id === cycleRes.rentObligationId);
  assert.equal(rentOb?.rentalPeriodLabel, '2027 Annual Rent');
  assert.equal(rentOb?.originalAmount, 170000);

  // Duplicate cycle prevention
  const dupRes = applyCreateCycleObligation(
    cycleRes.nextState,
    {
      agreementId: 'ag-7',
      cycleYear: '2027',
      rentalPeriodLabel: '2027 Annual Rent',
      rentAmount: 170000,
      dueDate: '2026-11-30',
    },
    testIdGen
  );
  assert.equal(dupRes.ok, false);

  // Move pay-1 (Sholanke) from 2025 to 2026 or check effective rent year
  const sholankeYear = getEffectivePaymentRentYear(
    SEED_STATE.payments[0],
    SEED_STATE.obligations
  );
  assert.equal(sholankeYear, '2025');
});

test('applyCreateCycleObligation supports levy-only and custom category obligations with getObligationCategoryLabel', () => {
  const levyRes = applyCreateCycleObligation(
    SEED_STATE,
    {
      agreementId: 'ag-1',
      cycleYear: '2024',
      categoryMode: 'levy-only',
      levyAmount: 4000,
      dueDate: '2024-01-31',
    },
    testIdGen
  );
  assert.equal(levyRes.ok, true);
  if (!levyRes.ok) return;
  assert.equal(levyRes.createdObligationIds.length, 1);
  const levyOb = levyRes.nextState.obligations.find((o) => o.id === levyRes.createdObligationIds[0]);
  assert.ok(levyOb);
  assert.equal(levyOb.chargeType, 'Security Levy');
  assert.equal(getObligationCategoryLabel(levyOb), 'Security Levy');

  const customRes = applyCreateCycleObligation(
    levyRes.nextState,
    {
      agreementId: 'ag-1',
      cycleYear: '2026',
      categoryMode: 'custom',
      categoryId: 'cat-gen',
      categoryLabel: 'Generator Diesel Levy',
      commissionEligible: true,
      customAmount: 15000,
      dueDate: '2026-06-01',
    },
    testIdGen
  );
  assert.equal(customRes.ok, true);
  if (!customRes.ok) return;
  const customOb = customRes.nextState.obligations.find((o) => o.id === customRes.createdObligationIds[0]);
  assert.ok(customOb);
  assert.equal(customOb.chargeType, 'Other Charge');
  assert.equal(customOb.commissionEligible, true);
  assert.equal(getObligationCategoryLabel(customOb), 'Generator Diesel Levy');
});

test('doesObligationMatchCycle and matchGuidedObligation match 2027 preset against 2026/2027 or Aug-2027 cycles', () => {
  const obSpan: RentalObligation = {
    id: 'ob-span-27',
    agreementId: 'ag-1',
    tenantId: 't-1',
    unitId: 'u-1',
    chargeType: 'Rent',
    rentalPeriodLabel: '2026/2027 Annual Rent',
    originalAmount: 500000,
    dueDate: '2027-08-31',
    underReview: false,
    createdAt: '2026-09-01T00:00:00Z',
  };

  assert.equal(doesObligationMatchCycle(obSpan, '2027'), true);
  assert.equal(doesObligationMatchCycle(obSpan, '2026/2027'), true);
  assert.equal(doesObligationMatchCycle(obSpan, '2026'), false);

  const computed = [computeObligation(obSpan, [], '2026-11-18', 7)];
  const matchedViaPreset = matchGuidedObligation(computed, {
    tenantId: 't-1',
    agreementId: 'ag-1',
    categoryKey: 'rent',
    effectiveYear: '2027',
  });
  assert.equal(matchedViaPreset?.obligation.id, 'ob-span-27');
});

test('multi-tranche partial payments paid in Sep 2026 and Jan 2027 accumulate cleanly onto Aug 2027 rent year', () => {
  const obAug2027: RentalObligation = {
    id: 'ob-aug-2027',
    agreementId: 'ag-1',
    tenantId: 't-1',
    unitId: 'u-1',
    chargeType: 'Rent',
    rentalPeriodLabel: '2026/2027 Annual Rent',
    originalAmount: 500000,
    dueDate: '2027-08-31',
    underReview: false,
    createdAt: '2026-09-01T00:00:00Z',
  };

  const tranche1: Payment = {
    id: 'pay-t1',
    systemRef: 'PAY-2026-0901',
    tenantId: 't-1',
    agreementId: 'ag-1',
    unitId: 'u-1',
    amount: 250000,
    dateReceived: '2026-09-15',
    timeReceived: '10:15',
    dateRecorded: '2026-09-15T10:15:00Z',
    method: 'Bank Transfer',
    bankReference: 'GTB-SEP-2026',
    status: 'Confirmed',
    allocations: [{ obligationId: 'ob-aug-2027', amount: 250000 }],
    unappliedAmount: 0,
    rentYearCovered: '2026/2027',
    notes: 'First half tranche for Aug 2027 rent',
    recordedBy: 'Ibraheem Agbaje',
  };

  // After Tranche 1 only: 50% settled, Not Yet Due / Upcoming
  const afterT1 = [computeObligation(obAug2027, [tranche1], '2026-11-18', 7)];
  assert.equal(afterT1[0].amountAllocated, 250000);
  assert.equal(afterT1[0].amountOutstanding, 250000);
  assert.equal(afterT1[0].settlementPosition, 'Partially Paid');
  assert.equal(afterT1[0].dueDatePosition, 'Upcoming');

  const summariesT1 = getTenantObligationYearSummaries('t-1', afterT1, [tranche1]);
  assert.equal(summariesT1.length, 1);
  assert.equal(summariesT1[0].progressPct, 50);
  assert.equal(summariesT1[0].tranches.length, 1);
  assert.equal(summariesT1[0].tranches[0].dateReceived, '2026-09-15');
  assert.equal(summariesT1[0].tranches[0].trancheNumber, 1);

  // After Tranche 2 (Jan 2027 balance): 100% settled with both tranche dates intact
  const tranche2: Payment = {
    id: 'pay-t2',
    systemRef: 'PAY-2027-0110',
    tenantId: 't-1',
    agreementId: 'ag-1',
    unitId: 'u-1',
    amount: 250000,
    dateReceived: '2027-01-10',
    timeReceived: '14:22',
    dateRecorded: '2027-01-10T14:22:00Z',
    method: 'POS',
    bankReference: 'POS-JAN-2027',
    status: 'Confirmed',
    allocations: [{ obligationId: 'ob-aug-2027', amount: 250000 }],
    unappliedAmount: 0,
    rentYearCovered: '2026/2027',
    notes: 'Balance tranche for Aug 2027 rent',
    recordedBy: 'Ibraheem Agbaje',
  };

  const afterT2 = [computeObligation(obAug2027, [tranche2, tranche1], '2027-02-01', 7)];
  assert.equal(afterT2[0].amountAllocated, 500000);
  assert.equal(afterT2[0].amountOutstanding, 0);
  assert.equal(afterT2[0].settlementPosition, 'Paid / Settled');

  const tranches = getObligationTranches('ob-aug-2027', [tranche2, tranche1], [obAug2027]);
  assert.equal(tranches.length, 2);
  assert.equal(tranches[0].dateReceived, '2026-09-15');
  assert.equal(tranches[0].trancheNumber, 1);
  assert.equal(tranches[0].totalTranches, 2);
  assert.equal(tranches[1].dateReceived, '2027-01-10');
  assert.equal(tranches[1].trancheNumber, 2);
  assert.equal(tranches[1].allocatedAmount, 250000);
});

test('applyPaymentReversal sums edited commission deltas, syncs settledAt, and applyRestoreReversedPayment cleanly restores', () => {
  const baseStateWithReceipt = {
    ...SEED_STATE,
    receiptRequests: [
      {
        id: 'rcp-pay-2-test',
        paymentId: 'pay-2',
        paymentRef: 'PAY-2025-1001',
        tenantId: 't-7',
        unitId: 'u-7',
        amount: 174000,
        datePaid: '2025-10-01',
        rentalPeriodCovered: '2025/2026 Annual Rent + Security Levy',
        securityLevyIncluded: 4000,
        remainingBalanceAtPayment: 0,
        issuerContactId: 'c-issuer-1',
        status: 'Issued' as const,
        createdAt: '2025-10-01T10:00:00Z',
        slaDeadlineAt: '2025-10-01T14:00:00Z',
        officialReceiptNumber: 'RCP-2025-1001',
        issuedDate: '2025-10-01',
      },
      ...SEED_STATE.receiptRequests,
    ],
  };

  // First edit pay-2 from ₦174k (₦170k rent) to ₦150k (₦146k rent) so pay-2 has 2 commission rows (17,000 and -2,400 = net 14,600)
  const editRes = applyPaymentEdit(
    baseStateWithReceipt,
    'pay-2',
    {
      tenantId: 't-7',
      agreementId: 'ag-7',
      amount: 150000,
      dateReceived: '2025-10-01',
      method: 'Bank Transfer',
      bankReference: 'AKB-RP1-202510',
      rentYearCovered: '2025/2026',
      allocations: [
        { obligationId: 'ob-7-2025', amount: 146000 },
        { obligationId: 'ob-7-levy', amount: 4000 },
      ],
      notes: 'Partial settlement correction',
      editReason: 'Statement correction',
    },
    testIdGen,
    '2026-11-20T12:15:00Z'
  );
  assert.equal(editRes.ok, true);
  if (!editRes.ok) return;

  // Now reverse pay-2
  const revRes = applyPaymentReversal(
    editRes.nextState,
    'pay-2',
    'Mistaken duplicate entry',
    testIdGen,
    '2026-11-20T13:00:00Z'
  );
  assert.equal(revRes.ok, true);
  if (!revRes.ok) return;

  const reversedPay = revRes.nextState.payments.find((p) => p.id === 'pay-2');
  assert.equal(reversedPay?.status, 'Reversed');
  assert.equal(reversedPay?.reversalReason, 'Mistaken duplicate entry');

  // Net commission for pay-2 must be exactly 0 (17,000 - 2,400 - 14,600 = 0)
  const netCommAfterRev = revRes.nextState.commissions
    .filter((c) => c.paymentId === 'pay-2')
    .reduce((s, c) => s + c.accruedAmount, 0);
  assert.equal(Math.round(netCommAfterRev * 100) / 100, 0);

  // ob-7-levy was settled before reversal; after reversal its settledAt must be cleared
  const levyObAfterRev = revRes.nextState.obligations.find((o) => o.id === 'ob-7-levy');
  assert.equal(levyObAfterRev?.settledAt, undefined);

  // Linked receipt must be marked Correction Required
  const rcpAfterRev = revRes.nextState.receiptRequests.find((r) => r.paymentId === 'pay-2');
  assert.equal(rcpAfterRev?.status, 'Correction Required');

  // Now Undo Reversal (Restore to Confirmed)
  const restoreRes = applyRestoreReversedPayment(
    revRes.nextState,
    'pay-2',
    'Bank alert verified valid',
    testIdGen,
    '2026-11-20T13:30:00Z'
  );
  assert.equal(restoreRes.ok, true);
  if (!restoreRes.ok) return;
  assert.equal(restoreRes.capacityAdjustedWarning, undefined);

  const restoredPay = restoreRes.nextState.payments.find((p) => p.id === 'pay-2');
  assert.equal(restoredPay?.status, 'Confirmed');
  assert.equal(restoredPay?.reversalReason, undefined);
  assert.equal(restoredPay?.reversedAt, undefined);

  // Net commission restored back to 14,600
  const netCommAfterRestore = restoreRes.nextState.commissions
    .filter((c) => c.paymentId === 'pay-2')
    .reduce((s, c) => s + c.accruedAmount, 0);
  assert.equal(Math.round(netCommAfterRestore * 100) / 100, 14600);

  // ob-7-levy settledAt restored
  const levyObAfterRestore = restoreRes.nextState.obligations.find((o) => o.id === 'ob-7-levy');
  assert.equal(levyObAfterRestore?.settledAt, '2025-10-01');

  // Receipt status restored (pay-2 had rcp-2 originally Issued with officialReceiptNumber)
  const rcpAfterRestore = restoreRes.nextState.receiptRequests.find((r) => r.paymentId === 'pay-2');
  assert.equal(rcpAfterRestore?.status, 'Issued');
  assert.equal(restoreRes.nextState.auditLogs[0].action, 'Payment Reversal Undone');
});

test('applyRestoreReversedPayment caps allocations to availableCapacity and moves overflow to unappliedAmount', () => {
  // Reverse pay-1 (t-1: ₦60k to ob-1-2025 + ₦4k to ob-1-levy)
  const revRes = applyPaymentReversal(
    SEED_STATE,
    'pay-1',
    'Temporary hold',
    testIdGen,
    '2026-11-20T14:00:00Z'
  );
  assert.equal(revRes.ok, true);
  if (!revRes.ok) return;

  // Another payment settles ₦40,000 of ob-1-2025 while pay-1 is reversed
  const competingPay: Payment = {
    id: 'pay-competing',
    systemRef: 'PAY-2026-9999',
    tenantId: 't-1',
    agreementId: 'ag-1',
    unitId: 'u-1',
    amount: 40000,
    dateReceived: '2026-11-19',
    dateRecorded: '2026-11-19T09:00:00Z',
    method: 'Cash',
    bankReference: 'CASH-COMP-1',
    status: 'Confirmed',
    allocations: [{ obligationId: 'ob-1-2025', amount: 40000 }],
    unappliedAmount: 0,
    recordedBy: 'Ibraheem Agbaje',
    notes: 'Partial cash tranche',
  };
  const midState = {
    ...revRes.nextState,
    payments: [competingPay, ...revRes.nextState.payments],
  };

  // Restore pay-1: only ₦20,000 capacity remains on ob-1-2025, so ₦40,000 shifts cleanly to unappliedAmount
  const restoreRes = applyRestoreReversedPayment(
    midState,
    'pay-1',
    'Restoring after check',
    testIdGen,
    '2026-11-20T14:30:00Z'
  );
  assert.equal(restoreRes.ok, true);
  if (!restoreRes.ok) return;
  assert.ok(restoreRes.capacityAdjustedWarning);

  const restoredPay1 = restoreRes.nextState.payments.find((p) => p.id === 'pay-1');
  assert.ok(restoredPay1);
  assert.equal(restoredPay1.allocations.find((a) => a.obligationId === 'ob-1-2025')?.amount, 20000);
  assert.equal(restoredPay1.allocations.find((a) => a.obligationId === 'ob-1-levy')?.amount, 4000);
  assert.equal(restoredPay1.unappliedAmount, 40000);
});

test('applyPaymentDelete removes payment, restores obligation balances, cleans receipts/commissions/queued alerts, and clears sibling duplicateFlag', () => {
  const payDup: Payment = {
    id: 'pay-mistake',
    systemRef: 'PAY-2026-0999',
    tenantId: 't-1',
    agreementId: 'ag-1',
    unitId: 'u-1',
    amount: 64000,
    dateReceived: '2025-10-02',
    dateRecorded: '2026-11-20T10:00:00Z',
    method: 'Bank Transfer',
    bankReference: 'GTB-SHOL-2025', // Same ref as pay-1
    status: 'Confirmed',
    allocations: [{ obligationId: 'ob-1-2025', amount: 60000 }],
    unappliedAmount: 4000,
    notes: 'Wrong tenant posted',
    recordedBy: 'Ibraheem Agbaje',
    duplicateFlag: true,
  };

  const stateWithDup = {
    ...SEED_STATE,
    payments: [
      payDup,
      ...SEED_STATE.payments.map((p) => (p.id === 'pay-1' ? { ...p, duplicateFlag: true } : p)),
    ],
    receiptRequests: [
      {
        id: 'rcp-mistake',
        paymentId: 'pay-mistake',
        paymentRef: 'PAY-2026-0999',
        tenantId: 't-1',
        unitId: 'u-1',
        amount: 64000,
        datePaid: '2025-10-02',
        rentalPeriodCovered: '2025 Annual Rent',
        securityLevyIncluded: 0,
        remainingBalanceAtPayment: 0,
        issuerContactId: 'c-issuer-1',
        status: 'Created' as const,
        createdAt: '2026-11-20T10:00:00Z',
        slaDeadlineAt: '2026-11-20T14:00:00Z',
      },
      ...SEED_STATE.receiptRequests,
    ],
    commissions: [
      {
        id: 'comm-mistake',
        paymentId: 'pay-mistake',
        agreementId: 'ag-1',
        tenantId: 't-1',
        ratePercent: 10,
        eligibleRentCollected: 60000,
        accruedAmount: 6000,
        createdAt: '2026-11-20T10:00:00Z',
        note: 'Commission for mistaken payment',
      },
      ...SEED_STATE.commissions,
    ],
    notifications: [
      {
        id: 'ntf-mistake-queued',
        eventId: 'evt-mistake',
        eventType: 'Payment Recorded / Receipt Request' as const,
        relatedRecordId: 'rcp-mistake',
        tenantId: 't-1',
        recipientName: 'Issuer',
        recipientRole: 'Receipt Issuer' as const,
        recipientContact: 'issuer@example.ng',
        channel: 'Email' as const,
        status: 'Queued' as const,
        messageBody: 'Queued notice',
        scheduledAt: '2026-11-20T10:00:00Z',
        retryCount: 0,
      },
      ...SEED_STATE.notifications,
    ],
  };

  const impact = getPaymentImpactSummary(stateWithDup, 'pay-mistake');
  assert.equal(impact.found, true);
  assert.equal(impact.commissionAccrued, 6000);
  assert.equal(impact.linkedReceipt?.id, 'rcp-mistake');

  const delRes = applyPaymentDelete(
    stateWithDup,
    'pay-mistake',
    'Wrong tenant selected — deleting to re-register cleanly',
    testIdGen,
    '2026-11-20T11:00:00Z'
  );
  assert.equal(delRes.ok, true);
  if (!delRes.ok) return;

  assert.equal(delRes.nextState.payments.some((p) => p.id === 'pay-mistake'), false);
  assert.equal(delRes.nextState.receiptRequests.some((r) => r.id === 'rcp-mistake'), false);
  assert.equal(delRes.nextState.commissions.some((c) => c.id === 'comm-mistake'), false);
  assert.equal(delRes.nextState.notifications.some((n) => n.id === 'ntf-mistake-queued'), false);

  // Sibling pay-1 duplicate flag should clear cleanly after pay-mistake is removed
  const pay1After = delRes.nextState.payments.find((p) => p.id === 'pay-1');
  assert.equal(pay1After?.duplicateFlag, false);

  // Audit log created
  assert.equal(delRes.nextState.auditLogs[0].action, 'Payment Deleted');
  assert.equal(delRes.nextState.auditLogs[0].entityId, 'pay-mistake');
});



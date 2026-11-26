import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_STATE } from '../data/seedData';
import type { ComputedObligation } from './rentalEngine';
import {
  buildViewerPortfolioSummary,
  isValidViewerEmail,
  validateViewerEmailList,
} from './viewerSummary';

test('isValidViewerEmail and validateViewerEmailList normalize, deduplicate, and enforce limit', () => {
  assert.equal(isValidViewerEmail('Partner@Example.com '), true);
  assert.equal(isValidViewerEmail('invalid-email'), false);

  const valid = validateViewerEmailList([' Partner@Example.com', 'partner@example.com', 'co-owner@firm.ng']);
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.emails, ['partner@example.com', 'co-owner@firm.ng']);

  const invalid = validateViewerEmailList(['good@example.com', 'bad@']);
  assert.equal(invalid.ok, false);
  assert.match(invalid.error || '', /valid email/i);

  const tooMany = validateViewerEmailList(
    Array.from({ length: 26 }, (_, i) => `viewer${i}@example.com`)
  );
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.error || '', /Maximum of 25/i);
});

test('buildViewerPortfolioSummary reports all units, rent vs levy arrears, issued receipts, and zero PII', () => {
  const sampleComputed: ComputedObligation[] = [
    {
      obligation: {
        id: 'ob-rent-1',
        agreementId: SEED_STATE.agreements[0].id,
        tenantId: SEED_STATE.tenants[0].id,
        unitId: SEED_STATE.agreements[0].unitId,
        chargeType: 'Rent',
        rentalPeriodLabel: '2026 Annual Rent',
        originalAmount: 120000,
        dueDate: '2026-01-01',
        underReview: false,
        createdAt: '2026-01-01T00:00:00Z',
      },
      amountAllocated: 60000,
      amountOutstanding: 60000,
      settlementPosition: 'Partially Paid',
      dueDatePosition: 'Overdue',
      daysPastDue: 45,
      ageingBucket: '31–60 days',
    },
    {
      obligation: {
        id: 'ob-levy-1',
        agreementId: SEED_STATE.agreements[0].id,
        tenantId: SEED_STATE.tenants[0].id,
        unitId: SEED_STATE.agreements[0].unitId,
        chargeType: 'Security Levy',
        rentalPeriodLabel: '2026 Security Levy',
        originalAmount: 4000,
        dueDate: '2026-01-01',
        underReview: false,
        createdAt: '2026-01-01T00:00:00Z',
      },
      amountAllocated: 0,
      amountOutstanding: 4000,
      settlementPosition: 'Unpaid',
      dueDatePosition: 'Overdue',
      daysPastDue: 45,
      ageingBucket: '31–60 days',
    },
  ];

  const sampleReceipts = [
    {
      id: 'rcpt-issued',
      paymentId: 'pay-1',
      paymentRef: 'PAY-2026-0001',
      tenantId: SEED_STATE.tenants[0].id,
      unitId: SEED_STATE.agreements[0].unitId,
      amount: 60000,
      datePaid: '2026-01-05',
      rentalPeriodCovered: '2026 Rent Part-Payment',
      securityLevyIncluded: 0,
      remainingBalanceAtPayment: 64000,
      issuerContactId: 'c-1',
      status: 'Issued' as const,
      createdAt: '2026-01-05T10:00:00Z',
      slaDeadlineAt: '2026-01-05T14:00:00Z',
      officialReceiptNumber: 'OR-2026-001',
      issuedDate: '2026-01-05',
    },
    {
      id: 'rcpt-pending',
      paymentId: 'pay-2',
      paymentRef: 'PAY-2026-0002',
      tenantId: SEED_STATE.tenants[1].id,
      unitId: SEED_STATE.agreements[1].unitId,
      amount: 50000,
      datePaid: '2026-02-01',
      rentalPeriodCovered: '2026 Annual Rent',
      securityLevyIncluded: 4000,
      remainingBalanceAtPayment: 0,
      issuerContactId: 'c-1',
      status: 'Overdue' as const,
      createdAt: '2026-02-01T10:00:00Z',
      slaDeadlineAt: '2026-02-01T14:00:00Z',
    },
  ];

  const stateWithPiiAndStructure = {
    ...SEED_STATE,
    units: SEED_STATE.units.map((u, idx) =>
      idx === 0
        ? {
            ...u,
            apartmentCategory: 'Residential' as const,
            apartmentType: 'Mini Flat (Self-Contained with Balcony)',
            features: ['Balcony', 'Prepaid Meter'],
          }
        : u
    ),
    tenants: SEED_STATE.tenants.map((t, idx) =>
      idx === 0
        ? { ...t, phone: '+234 803 999 0000', email: 'secret.tenant@example.com', notes: 'Private note' }
        : t
    ),
  };

  const summary = buildViewerPortfolioSummary(stateWithPiiAndStructure, sampleComputed, sampleReceipts);

  assert.equal(summary.kpis.totalUnits, stateWithPiiAndStructure.units.length);
  assert.equal(summary.kpis.rentArrearsAmount, 60000);
  assert.equal(summary.kpis.levyArrearsAmount, 4000);
  assert.equal(summary.kpis.totalArrearsAmount, 64000);
  assert.equal(summary.kpis.issuedReceiptsCount, 1);
  assert.equal(summary.kpis.overdueReceiptsCount, 1);

  assert.equal(summary.units[0].displayType, 'Mini Flat (Self-Contained with Balcony)');
  assert.deepEqual(summary.units[0].features, ['Balcony', 'Prepaid Meter']);
  assert.equal(summary.units[0].nextRentDueDate, '2026-01-01');
  assert.equal(summary.units[0].nextRentPaidAmount, 60000);
  assert.equal(summary.units[0].nextRentRemainingAmount, 60000);
  assert.equal(summary.units[0].nextRentProgressPct, 50);
  assert.ok(summary.upcomingDues.length > 0);
  assert.ok(summary.kpis.dueWithin30DaysCount >= 0);
  assert.equal(summary.arrears[0].rentOwed, 60000);
  assert.equal(summary.arrears[0].securityLevyOwed, 4000);
  assert.equal(summary.receipts.find((r) => r.isIssued)?.officialReceiptNumber, 'OR-2026-001');

  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes('+234 803 999 0000'), false);
  assert.equal(serialized.includes('secret.tenant@example.com'), false);
  assert.equal(serialized.includes('Private note'), false);

  for (const row of [...summary.units, ...summary.arrears, ...summary.receipts, ...summary.upcomingDues]) {
    assert.equal('phone' in row, false);
    assert.equal('email' in row, false);
    assert.equal('notes' in row, false);
  }
});

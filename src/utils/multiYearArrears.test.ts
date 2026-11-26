import test from 'node:test';
import assert from 'node:assert/strict';
import type { Agreement, Payment, RentalObligation, Tenant, Unit } from '../types/rental';
import { computeObligation } from './rentalEngine';
import {
  advanceDateByCycle,
  analyzeTenantArrears,
  buildMonthlyCollectionsSeries,
  buildNextRentDueSchedule,
  buildPropertyTypeContribution,
} from './multiYearArrears';

test('analyzeTenantArrears flags multi-year debtors and separates rent vs security levy dues', () => {
  const obs: RentalObligation[] = [
    {
      id: 'ob-2025',
      agreementId: 'ag-1',
      tenantId: 't-sheikh',
      unitId: 'u-rp3',
      chargeType: 'Rent',
      rentalPeriodLabel: '2025 Annual Rent',
      originalAmount: 85000,
      dueDate: '2025-01-31',
      underReview: false,
      createdAt: '2025-01-01T00:00:00Z',
    },
    {
      id: 'ob-2026',
      agreementId: 'ag-1',
      tenantId: 't-sheikh',
      unitId: 'u-rp3',
      chargeType: 'Rent',
      rentalPeriodLabel: '2026 Annual Rent',
      originalAmount: 85000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'ob-levy',
      agreementId: 'ag-1',
      tenantId: 't-sheikh',
      unitId: 'u-rp3',
      chargeType: 'Security Levy',
      rentalPeriodLabel: '2025 & 2026 Security Levy',
      originalAmount: 8000,
      dueDate: '2025-01-31',
      underReview: false,
      createdAt: '2025-01-01T00:00:00Z',
    },
  ];

  const computed = obs.map((o) => computeObligation(o, [], '2026-11-18', 7));
  const profile = analyzeTenantArrears('t-sheikh', computed);

  assert.equal(profile.isMultiYear, true);
  assert.equal(profile.hasMultipleDues, true);
  assert.equal(profile.hasUnpaidSecurityLevy, true);
  assert.deepEqual(profile.unpaidYears, ['2025', '2026']);
  assert.equal(profile.unpaidRentAmount, 170000);
  assert.equal(profile.unpaidLevyAmount, 8000);
  assert.equal(profile.totalOutstanding, 178000);
  assert.equal(profile.tier, 'Multi-Year Debtor');
});

test('analyzeTenantArrears identifies single-year Rent + Security Levy as Multiple Dues', () => {
  const obs: RentalObligation[] = [
    {
      id: 'ob-r',
      agreementId: 'ag-2',
      tenantId: 't-kayode',
      unitId: 'u-2',
      chargeType: 'Rent',
      rentalPeriodLabel: '2026 Annual Rent',
      originalAmount: 120000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'ob-l',
      agreementId: 'ag-2',
      tenantId: 't-kayode',
      unitId: 'u-2',
      chargeType: 'Security Levy',
      rentalPeriodLabel: '2026 Security Levy',
      originalAmount: 4000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const computed = obs.map((o) => computeObligation(o, [], '2026-11-18', 7));
  const profile = analyzeTenantArrears('t-kayode', computed);

  assert.equal(profile.isMultiYear, false);
  assert.equal(profile.hasMultipleDues, true);
  assert.equal(profile.totalOutstanding, 124000);
  assert.equal(profile.tier, 'Multiple Dues (Rent + Levy)');
});

test('chart aggregators compute monthly rent collections and Shops vs Apartments contribution accurately', () => {
  const series = buildMonthlyCollectionsSeries([
    {
      id: 'p1',
      systemRef: 'PAY-1',
      tenantId: 't1',
      agreementId: 'a1',
      unitId: 'u1',
      amount: 60000,
      dateReceived: '2026-01-21',
      dateRecorded: '2026-01-21T10:00:00Z',
      method: 'Bank Transfer',
      bankReference: 'R1',
      status: 'Confirmed',
      allocations: [],
      unappliedAmount: 0,
      notes: '',
      recordedBy: 'Ibraheem Agbaje',
    },
    {
      id: 'p2',
      systemRef: 'PAY-2',
      tenantId: 't2',
      agreementId: 'a2',
      unitId: 'u2',
      amount: 120000,
      dateReceived: '2026-01-25',
      dateRecorded: '2026-01-25T10:00:00Z',
      method: 'Bank Transfer',
      bankReference: 'R2',
      status: 'Confirmed',
      allocations: [],
      unappliedAmount: 0,
      notes: '',
      recordedBy: 'Ibraheem Agbaje',
    },
  ]);

  assert.equal(series.length, 1);
  assert.equal(series[0].amount, 180000);
  assert.equal(series[0].count, 2);

  const contrib = buildPropertyTypeContribution(
    [
      { id: 'u1', code: 'Room 1', name: 'Room 1', type: 'Room', floorOrWing: 'Main', occupancyStatus: 'Occupied' },
      { id: 'u2', code: 'Shop 01', name: 'Shop 01', type: 'Shop', floorOrWing: 'Frontage', occupancyStatus: 'Occupied' },
    ],
    []
  );
  assert.equal(contrib[0].segment, 'Apartments & Rooms');
  assert.equal(contrib[0].unitCount, 1);
  assert.equal(contrib[1].segment, 'Shops, Kiosks & Containers');
  assert.equal(contrib[1].unitCount, 1);
});

test('analyzeTenantArrears separates Rent, Security Levy, and custom Other Charge obligations distinctly', () => {
  const obs: RentalObligation[] = [
    {
      id: 'ob-rent-only',
      agreementId: 'ag-9',
      tenantId: 't-sep',
      unitId: 'u-9',
      chargeType: 'Rent',
      rentalPeriodLabel: '2026 Annual Rent',
      originalAmount: 60000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'ob-levy-only',
      agreementId: 'ag-9',
      tenantId: 't-sep',
      unitId: 'u-9',
      chargeType: 'Security Levy',
      rentalPeriodLabel: '2026 Security Levy',
      originalAmount: 4000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'ob-custom',
      agreementId: 'ag-9',
      tenantId: 't-sep',
      unitId: 'u-9',
      chargeType: 'Other Charge',
      categoryLabel: 'Borehole & Sanitation',
      rentalPeriodLabel: '2026 Borehole & Sanitation',
      originalAmount: 5000,
      dueDate: '2026-01-31',
      underReview: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  // Suppose Rent is fully paid (₦60k), while Security Levy & Borehole remain unpaid
  const computed = obs.map((o) =>
    computeObligation(
      o,
      [
        {
          id: 'p-rent',
          systemRef: 'PAY-SEP-1',
          tenantId: 't-sep',
          agreementId: 'ag-9',
          unitId: 'u-9',
          amount: 60000,
          dateReceived: '2026-01-20',
          dateRecorded: '2026-01-20T10:00:00Z',
          method: 'Bank Transfer',
          bankReference: 'REF-1',
          status: 'Confirmed',
          allocations: [{ obligationId: 'ob-rent-only', amount: 60000 }],
          unappliedAmount: 0,
          notes: '',
          recordedBy: 'Manager',
        },
      ],
      '2026-11-18',
      7
    )
  );
  const profile = analyzeTenantArrears('t-sep', computed);
  assert.equal(profile.unpaidRentAmount, 0);
  assert.equal(profile.unpaidLevyAmount, 4000);
  assert.equal(profile.unpaidOtherAmount, 5000);
  assert.equal(profile.unpaidOtherCycles.length, 1);
  assert.equal(profile.unpaidOtherCycles[0].categoryLabel, 'Borehole & Sanitation');
  assert.equal(profile.hasUnpaidSecurityLevy, true);
  assert.equal(profile.totalOutstanding, 9000);
});

test('advanceDateByCycle and buildNextRentDueSchedule compute upcoming, partially paid, and projected renewals accurately', () => {
  assert.equal(advanceDateByCycle('2026-02-28', 'Yearly'), '2027-02-28');
  assert.equal(advanceDateByCycle('2026-01-31', 'Monthly'), '2026-02-28');
  assert.equal(advanceDateByCycle('2027-08-31', 'Yearly'), '2028-08-31');

  const units: Unit[] = [
    { id: 'u-partial', code: 'R&P-1', name: 'R&P 1', type: 'Room & Parlour', floorOrWing: 'Main', occupancyStatus: 'Occupied' },
    { id: 'u-settled', code: 'Shop 02', name: 'Shop 02', type: 'Shop', floorOrWing: 'Front', occupancyStatus: 'Occupied' },
  ];
  const tenants: Tenant[] = [
    { id: 't-partial', firstName: 'Amina', lastName: 'Bello', phone: '', email: '', archived: false, notificationsPaused: false, historicalLateCycles: 0, createdAt: '2026-01-01T00:00:00Z' },
    { id: 't-settled', firstName: 'Chidi', lastName: 'Okafor', phone: '', email: '', archived: false, notificationsPaused: false, historicalLateCycles: 0, createdAt: '2026-01-01T00:00:00Z' },
  ];
  const agreements: Agreement[] = [
    { id: 'ag-p', tenantId: 't-partial', unitId: 'u-partial', status: 'Active', rentCycle: 'Yearly', agreedRent: 500000, securityLevy: 4000, startDate: '2026-09-01', endDate: '2027-08-31', dueDate: '2027-08-31', createdAt: '2026-09-01T00:00:00Z' },
    { id: 'ag-s', tenantId: 't-settled', unitId: 'u-settled', status: 'Active', rentCycle: 'Yearly', agreedRent: 120000, securityLevy: 0, startDate: '2026-02-01', endDate: '2027-01-31', dueDate: '2027-01-31', createdAt: '2026-02-01T00:00:00Z' },
  ];
  const obligations: RentalObligation[] = [
    { id: 'ob-p-2027', agreementId: 'ag-p', tenantId: 't-partial', unitId: 'u-partial', chargeType: 'Rent', rentalPeriodLabel: '2026/2027 Annual Rent', originalAmount: 500000, dueDate: '2027-08-31', underReview: false, createdAt: '2026-09-01T00:00:00Z' },
    { id: 'ob-s-2026', agreementId: 'ag-s', tenantId: 't-settled', unitId: 'u-settled', chargeType: 'Rent', rentalPeriodLabel: '2026 Annual Rent', originalAmount: 120000, dueDate: '2026-01-31', underReview: false, settledAt: '2026-01-20', createdAt: '2026-01-01T00:00:00Z' },
  ];
  const payments: Payment[] = [
    {
      id: 'pay-p1',
      systemRef: 'PAY-P1',
      tenantId: 't-partial',
      agreementId: 'ag-p',
      unitId: 'u-partial',
      amount: 250000,
      dateReceived: '2026-09-15',
      dateRecorded: '2026-09-15T10:00:00Z',
      method: 'Bank Transfer',
      bankReference: 'SEP-HALF',
      status: 'Confirmed',
      allocations: [{ obligationId: 'ob-p-2027', amount: 250000 }],
      unappliedAmount: 0,
      notes: '',
      recordedBy: 'Manager',
    },
    {
      id: 'pay-s1',
      systemRef: 'PAY-S1',
      tenantId: 't-settled',
      agreementId: 'ag-s',
      unitId: 'u-settled',
      amount: 120000,
      dateReceived: '2026-01-20',
      dateRecorded: '2026-01-20T10:00:00Z',
      method: 'Bank Transfer',
      bankReference: 'JAN-FULL',
      status: 'Confirmed',
      allocations: [{ obligationId: 'ob-s-2026', amount: 120000 }],
      unappliedAmount: 0,
      notes: '',
      recordedBy: 'Manager',
    },
  ];

  const computed = obligations.map((o) => computeObligation(o, payments, '2026-11-18', 7));
  const schedule = buildNextRentDueSchedule(agreements, computed, units, tenants, payments, '2026-11-18');

  assert.equal(schedule.length, 2);
  // Sorted ascending by dueDate: Shop 02 due 2027-01-31 comes before R&P-1 due 2027-08-31
  assert.equal(schedule[0].unitCode, 'Shop 02');
  assert.equal(schedule[0].dueDate, '2027-01-31');
  assert.equal(schedule[0].source, 'Projected Renewal');
  assert.equal(schedule[0].urgency, 'Upcoming');

  assert.equal(schedule[1].unitCode, 'R&P-1');
  assert.equal(schedule[1].dueDate, '2027-08-31');
  assert.equal(schedule[1].source, 'Partially Paid Cycle');
  assert.equal(schedule[1].amountPaid, 250000);
  assert.equal(schedule[1].amountRemaining, 250000);
  assert.equal(schedule[1].progressPct, 50);
  assert.equal(schedule[1].trancheCount, 1);
  assert.equal(schedule[1].urgency, 'Scheduled');
});


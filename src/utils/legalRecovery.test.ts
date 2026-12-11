import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecoveryMatters,
  classifyRecoveryStage,
  deriveRecoveryThresholds,
  type RecoveryMatterInput,
} from './legalRecovery';

const thresholds = { demandDays: 30, noticeDays: 90, escalateDays: 270 };

test('deriveRecoveryThresholds falls back to sane defaults and stays ordered', () => {
  const t = deriveRecoveryThresholds({});
  assert.ok(t.demandDays < t.noticeDays, 'demand before notice');
  assert.ok(t.noticeDays < t.escalateDays, 'notice before escalate');
  assert.equal(t.escalateDays, t.noticeDays + 180, 'escalate reflects ~6-month notice window');
});

test('deriveRecoveryThresholds honors configured arrears policy', () => {
  const t = deriveRecoveryThresholds({
    gracePeriodDays: 5,
    persistentArrearsDays: 45,
    chronicDelinquencyDays: 120,
  });
  assert.equal(t.demandDays, 45);
  assert.equal(t.noticeDays, 120);
  assert.equal(t.escalateDays, 300);
});

test('classifyRecoveryStage maps day bands to stages', () => {
  assert.equal(classifyRecoveryStage(10, thresholds), 'Monitor');
  assert.equal(classifyRecoveryStage(30, thresholds), 'Demand');
  assert.equal(classifyRecoveryStage(90, thresholds), 'Notice Due');
  assert.equal(classifyRecoveryStage(300, thresholds), 'Escalate');
});

test('buildRecoveryMatters excludes non-overdue and zero-overdue rows', () => {
  const rows: RecoveryMatterInput[] = [
    { tenantId: 't1', tenantName: 'A', unitCode: 'U1', overdueAmount: 0, totalOwed: 0, maxDaysPastDue: 0, isOverdue: false },
    { tenantId: 't2', tenantName: 'B', unitCode: 'U2', overdueAmount: 0, totalOwed: 5000, maxDaysPastDue: 40, isOverdue: true },
    { tenantId: 't3', tenantName: 'C', unitCode: 'U3', overdueAmount: 100000, totalOwed: 100000, maxDaysPastDue: 40, isOverdue: true },
  ];
  const matters = buildRecoveryMatters(rows, thresholds);
  assert.equal(matters.length, 1);
  assert.equal(matters[0].tenantId, 't3');
  assert.equal(matters[0].stage, 'Demand');
  assert.equal(matters[0].monthsOverdue, 1);
});

test('buildRecoveryMatters sorts most-advanced stage first, then by amount', () => {
  const rows: RecoveryMatterInput[] = [
    { tenantId: 'demand', tenantName: 'D', unitCode: 'U1', overdueAmount: 900000, totalOwed: 900000, maxDaysPastDue: 40, isOverdue: true },
    { tenantId: 'escalate', tenantName: 'E', unitCode: 'U2', overdueAmount: 100000, totalOwed: 100000, maxDaysPastDue: 300, isOverdue: true },
    { tenantId: 'notice', tenantName: 'N', unitCode: 'U3', overdueAmount: 500000, totalOwed: 500000, maxDaysPastDue: 120, isOverdue: true },
  ];
  const matters = buildRecoveryMatters(rows, thresholds);
  assert.deepEqual(
    matters.map((m) => m.tenantId),
    ['escalate', 'notice', 'demand'],
    'Escalate > Notice Due > Demand regardless of amount'
  );
});

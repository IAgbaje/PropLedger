import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OVERVIEW_PRIORITY_DISMISSED_KEY,
  rankPriorityActions,
  readPriorityDismissed,
  scorePriorityAction,
  writePriorityDismissed,
  type PriorityAction,
  type StorageLike,
} from './overviewPriority';

function action(over: Partial<PriorityAction>): PriorityAction {
  return {
    id: over.id ?? 'x',
    kind: over.kind ?? 'overdue-arrears',
    amount: over.amount ?? 0,
    ageDays: over.ageDays ?? 0,
    title: over.title ?? 't',
    subtitle: over.subtitle ?? 's',
    recommendedAction: over.recommendedAction ?? 'message',
    tenantId: over.tenantId,
    unitId: over.unitId,
  };
}

test('score rises with amount and age', () => {
  const small = scorePriorityAction({ kind: 'overdue-arrears', amount: 10_000, ageDays: 5 });
  const bigger = scorePriorityAction({ kind: 'overdue-arrears', amount: 1_000_000, ageDays: 5 });
  const older = scorePriorityAction({ kind: 'overdue-arrears', amount: 10_000, ageDays: 120 });
  assert.ok(bigger > small, 'larger amount scores higher');
  assert.ok(older > small, 'older scores higher');
});

test('kind weighting: SLA receipt and broken promise outrank equal-size/age arrears', () => {
  const base = { amount: 500_000, ageDays: 20 };
  const arrears = scorePriorityAction({ kind: 'overdue-arrears', ...base });
  const promise = scorePriorityAction({ kind: 'breached-promise', ...base });
  const receipt = scorePriorityAction({ kind: 'sla-receipt', ...base });
  const renewal = scorePriorityAction({ kind: 'renewal-due', ...base });
  assert.ok(receipt > arrears);
  assert.ok(promise > arrears);
  assert.ok(renewal < arrears, 'upcoming renewal is lower priority than live arrears');
});

test('negative/zero amount and age are clamped (no NaN, no negative score)', () => {
  const s = scorePriorityAction({ kind: 'overdue-arrears', amount: -5, ageDays: -10 });
  assert.ok(Number.isFinite(s));
  assert.ok(s >= 0);
});

test('rankPriorityActions sorts most-urgent-first and caps the list', () => {
  const actions = [
    action({ id: 'minor', kind: 'renewal-due', amount: 50_000, ageDays: 0 }),
    action({ id: 'huge-old', kind: 'overdue-arrears', amount: 2_000_000, ageDays: 90 }),
    action({ id: 'sla', kind: 'sla-receipt', amount: 400_000, ageDays: 10 }),
  ];
  const ranked = rankPriorityActions(actions, 2);
  assert.equal(ranked.length, 2, 'respects the limit');
  assert.equal(ranked[0].id, 'huge-old', 'biggest oldest debt leads');
  assert.ok(ranked.find((a) => a.id === 'minor') === undefined, 'low-priority renewal dropped');
});

test('ties on score fall back to raw amount', () => {
  const a = action({ id: 'a', amount: 100_000, ageDays: 10 });
  const b = action({ id: 'b', amount: 300_000, ageDays: 10 });
  const ranked = rankPriorityActions([a, b], 2);
  assert.equal(ranked[0].id, 'b');
});

test('priority dismissal helpers persist and clear cleanly across errors', () => {
  const map = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };

  assert.equal(readPriorityDismissed(undefined, OVERVIEW_PRIORITY_DISMISSED_KEY), false);
  assert.equal(readPriorityDismissed(storage, OVERVIEW_PRIORITY_DISMISSED_KEY), false);

  writePriorityDismissed(storage, OVERVIEW_PRIORITY_DISMISSED_KEY, true);
  assert.equal(readPriorityDismissed(storage, OVERVIEW_PRIORITY_DISMISSED_KEY), true);

  writePriorityDismissed(storage, OVERVIEW_PRIORITY_DISMISSED_KEY, false);
  assert.equal(readPriorityDismissed(storage, OVERVIEW_PRIORITY_DISMISSED_KEY), false);

  const throwingStorage: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(readPriorityDismissed(throwingStorage, OVERVIEW_PRIORITY_DISMISSED_KEY), false);
  assert.doesNotThrow(() => writePriorityDismissed(throwingStorage, OVERVIEW_PRIORITY_DISMISSED_KEY, true));
});


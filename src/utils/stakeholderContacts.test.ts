import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_STATE } from '../data/seedData';
import type { RentalAppState } from '../types/rental';
import {
  applyStakeholderCreate,
  applyStakeholderDelete,
  applyStakeholderUpdate,
  validateAndNormalizeStakeholderInput,
} from './stakeholderContacts';

function makeUid() {
  let i = 0;
  return (prefix: string) => `${prefix}-test-${++i}`;
}

function cloneSeed(): RentalAppState {
  return JSON.parse(JSON.stringify(SEED_STATE)) as RentalAppState;
}

test('validateAndNormalizeStakeholderInput rejects missing name, invalid email, and missing channels', () => {
  assert.equal(
    validateAndNormalizeStakeholderInput({
      name: '   ',
      role: 'Lawyer',
      phone: '+234800',
      email: '',
      smsEnabled: true,
      emailEnabled: false,
      receivesArrearsEscalations: true,
    }).ok,
    false
  );

  assert.equal(
    validateAndNormalizeStakeholderInput({
      name: 'Test Contact',
      role: 'Lawyer',
      phone: '+234800',
      email: 'not-an-email',
      smsEnabled: true,
      emailEnabled: true,
      receivesArrearsEscalations: true,
    }).ok,
    false
  );

  assert.equal(
    validateAndNormalizeStakeholderInput({
      name: 'Test Contact',
      role: 'Additional Contact',
      phone: '',
      email: '',
      smsEnabled: false,
      emailEnabled: false,
      receivesArrearsEscalations: false,
    }).ok,
    false
  );
});

test('validateAndNormalizeStakeholderInput disables channel flags when corresponding address is cleared', () => {
  const res = validateAndNormalizeStakeholderInput({
    name: '  Chidi Okonkwo ',
    role: 'Property Manager',
    phone: '',
    email: ' chidi@example.com ',
    smsEnabled: true,
    emailEnabled: true,
    receivesArrearsEscalations: false,
    isPrimaryReceiptIssuer: true,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.name, 'Chidi Okonkwo');
    assert.equal(res.value.email, 'chidi@example.com');
    assert.equal(res.value.smsEnabled, false);
    assert.equal(res.value.emailEnabled, true);
    assert.equal(res.value.isPrimaryReceiptIssuer, undefined);
  }
});

test('applyStakeholderUpdate updates name, role, phone, email, and logs profile audit delta', () => {
  const state = cloneSeed();
  const res = applyStakeholderUpdate(
    state,
    'c-issuer-1',
    {
      name: 'Aisha Balogun',
      role: 'Property Manager',
      phone: '+234 802 999 0000',
      email: 'aisha.manager@agbasaffys.ng',
      smsEnabled: true,
      emailEnabled: true,
      receivesArrearsEscalations: true,
    },
    makeUid()
  );
  assert.equal(res.ok, true);
  const updated = res.state!.contacts.find((c) => c.id === 'c-issuer-1')!;
  assert.equal(updated.name, 'Aisha Balogun');
  assert.equal(updated.role, 'Property Manager');
  assert.equal(updated.phone, '+234 802 999 0000');
  assert.equal(updated.email, 'aisha.manager@agbasaffys.ng');
  assert.equal(updated.receivesArrearsEscalations, true);
  assert.equal(updated.isPrimaryReceiptIssuer, undefined);

  const audit = res.state!.auditLogs[0];
  assert.equal(audit.action, 'Stakeholder Contact Updated');
  assert.ok(audit.previousValue?.includes('Aisha'));
  assert.ok(audit.newValue?.includes('Aisha Balogun'));
});

test('applyStakeholderCreate and primary receipt issuer promotion keep primary flag unique', () => {
  const state = cloneSeed();
  const created = applyStakeholderCreate(
    state,
    {
      name: 'Tunde Bello',
      role: 'Receipt Issuer',
      phone: '+234 809 555 1234',
      email: 'tunde@agbasaffys.ng',
      smsEnabled: true,
      emailEnabled: true,
      receivesArrearsEscalations: false,
      isPrimaryReceiptIssuer: true,
    },
    makeUid()
  );
  assert.equal(created.ok, true);
  const oldPrimary = created.state!.contacts.find((c) => c.id === 'c-issuer-1')!;
  const newPrimary = created.state!.contacts.find((c) => c.id === created.contact!.id)!;
  assert.equal(Boolean(oldPrimary.isPrimaryReceiptIssuer), false);
  assert.equal(newPrimary.isPrimaryReceiptIssuer, true);
});

test('applyStakeholderDelete removes non-last stakeholder and prevents deleting the final contact', () => {
  const state = cloneSeed();
  const deleted = applyStakeholderDelete(state, 'c-add-1', makeUid());
  assert.equal(deleted.ok, true);
  assert.equal(deleted.state!.contacts.some((c) => c.id === 'c-add-1'), false);
  assert.equal(deleted.state!.auditLogs[0].action, 'Stakeholder Contact Removed');

  const singleState: RentalAppState = {
    ...state,
    contacts: [state.contacts[0]],
  };
  const blocked = applyStakeholderDelete(singleState, state.contacts[0].id, makeUid());
  assert.equal(blocked.ok, false);
});

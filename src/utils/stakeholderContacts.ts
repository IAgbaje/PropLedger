import type {
  AuditLogEntry,
  RentalAppState,
  StakeholderContact,
  StakeholderRole,
} from '../types/rental';

export const STAKEHOLDER_ROLES: StakeholderRole[] = [
  'Property Manager',
  'Receipt Issuer',
  'Lawyer',
  'Additional Contact',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface StakeholderInput {
  name: string;
  role: StakeholderRole;
  phone: string;
  email: string;
  smsEnabled: boolean;
  emailEnabled: boolean;
  receivesArrearsEscalations: boolean;
  isPrimaryReceiptIssuer?: boolean;
  isBackupEscalation?: boolean;
}

export interface StakeholderMutationResult {
  ok: boolean;
  error?: string;
  state?: RentalAppState;
  contact?: StakeholderContact;
}

function makeContactAudit(
  actor: string,
  entityId: string,
  action: string,
  summary: string,
  uid: (prefix: string) => string,
  opts?: { previousValue?: string; newValue?: string }
): AuditLogEntry {
  return {
    id: uid('aud'),
    timestamp: new Date().toISOString(),
    actor: actor.slice(0, 120),
    entityType: 'Contact',
    entityId: entityId.slice(0, 128),
    action: action.slice(0, 120),
    summary: summary.slice(0, 1000),
    ...(opts?.previousValue ? { previousValue: opts.previousValue.slice(0, 300) } : {}),
    ...(opts?.newValue ? { newValue: opts.newValue.slice(0, 300) } : {}),
  };
}

function summarizeContact(c: Pick<StakeholderContact, 'name' | 'role' | 'phone' | 'email' | 'smsEnabled' | 'emailEnabled' | 'receivesArrearsEscalations'>): string {
  const channels: string[] = [];
  if (c.phone) channels.push(`${c.phone}${c.smsEnabled ? ' (SMS on)' : ' (SMS off)'}`);
  if (c.email) channels.push(`${c.email}${c.emailEnabled ? ' (Email on)' : ' (Email off)'}`);
  if (c.receivesArrearsEscalations) channels.push('Escalations');
  return `${c.name} · ${c.role} · ${channels.join(' · ') || 'No channels'}`.slice(0, 300);
}

export function validateAndNormalizeStakeholderInput(
  input: StakeholderInput
): { ok: true; value: StakeholderInput } | { ok: false; error: string } {
  const name = input.name.trim();
  const phone = input.phone.trim();
  const email = input.email.trim();

  if (!name) {
    return { ok: false, error: 'Stakeholder name is required.' };
  }
  if (name.length > 120) {
    return { ok: false, error: 'Stakeholder name must be 120 characters or fewer.' };
  }
  if (!STAKEHOLDER_ROLES.includes(input.role)) {
    return { ok: false, error: 'Select a valid stakeholder role.' };
  }
  if (phone.length > 40) {
    return { ok: false, error: 'Phone number must be 40 characters or fewer.' };
  }
  if (email.length > 254) {
    return { ok: false, error: 'Email address must be 254 characters or fewer.' };
  }
  if (email && !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Enter a valid email address or leave email blank.' };
  }
  if (!phone && !email) {
    return {
      ok: false,
      error: 'Provide at least one contact channel (phone number or email address).',
    };
  }

  const smsEnabled = Boolean(phone) && Boolean(input.smsEnabled);
  const emailEnabled = Boolean(email) && Boolean(input.emailEnabled);
  const isPrimaryReceiptIssuer =
    input.role === 'Receipt Issuer' ? Boolean(input.isPrimaryReceiptIssuer) : false;
  const isBackupEscalation = Boolean(input.isBackupEscalation);

  return {
    ok: true,
    value: {
      name,
      role: input.role,
      phone,
      email,
      smsEnabled,
      emailEnabled,
      receivesArrearsEscalations: Boolean(input.receivesArrearsEscalations),
      ...(isPrimaryReceiptIssuer ? { isPrimaryReceiptIssuer: true } : {}),
      ...(isBackupEscalation ? { isBackupEscalation: true } : {}),
    },
  };
}

export function applyStakeholderCreate(
  state: RentalAppState,
  input: StakeholderInput,
  uid: (prefix: string) => string
): StakeholderMutationResult {
  const validated = validateAndNormalizeStakeholderInput(input);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  const newContact: StakeholderContact = {
    id: uid('c'),
    ...validated.value,
  };

  const baseContacts = newContact.isPrimaryReceiptIssuer
    ? state.contacts.map((c) =>
        c.isPrimaryReceiptIssuer ? { ...c, isPrimaryReceiptIssuer: false } : c
      )
    : state.contacts;

  return {
    ok: true,
    contact: newContact,
    state: {
      ...state,
      contacts: [...baseContacts, newContact],
      auditLogs: [
        makeContactAudit(
          state.property.managerName,
          newContact.id,
          'Stakeholder Contact Added',
          `Added ${newContact.name} as ${newContact.role}.`,
          uid,
          { newValue: summarizeContact(newContact) }
        ),
        ...state.auditLogs,
      ],
    },
  };
}

export function applyStakeholderUpdate(
  state: RentalAppState,
  contactId: string,
  patch: Partial<StakeholderContact>,
  uid: (prefix: string) => string
): StakeholderMutationResult {
  const target = state.contacts.find((c) => c.id === contactId);
  if (!target) {
    return { ok: false, error: 'Stakeholder contact not found.' };
  }

  const merged: StakeholderInput = {
    name: patch.name !== undefined ? patch.name : target.name,
    role: patch.role !== undefined ? patch.role : target.role,
    phone: patch.phone !== undefined ? patch.phone : target.phone,
    email: patch.email !== undefined ? patch.email : target.email,
    smsEnabled: patch.smsEnabled !== undefined ? patch.smsEnabled : target.smsEnabled,
    emailEnabled: patch.emailEnabled !== undefined ? patch.emailEnabled : target.emailEnabled,
    receivesArrearsEscalations:
      patch.receivesArrearsEscalations !== undefined
        ? patch.receivesArrearsEscalations
        : target.receivesArrearsEscalations,
    isPrimaryReceiptIssuer:
      patch.isPrimaryReceiptIssuer !== undefined
        ? patch.isPrimaryReceiptIssuer
        : target.isPrimaryReceiptIssuer,
    isBackupEscalation:
      patch.isBackupEscalation !== undefined
        ? patch.isBackupEscalation
        : target.isBackupEscalation,
  };

  const validated = validateAndNormalizeStakeholderInput(merged);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  const updated: StakeholderContact = {
    id: target.id,
    name: validated.value.name,
    role: validated.value.role,
    phone: validated.value.phone,
    email: validated.value.email,
    smsEnabled: validated.value.smsEnabled,
    emailEnabled: validated.value.emailEnabled,
    receivesArrearsEscalations: validated.value.receivesArrearsEscalations,
    ...(validated.value.isPrimaryReceiptIssuer ? { isPrimaryReceiptIssuer: true } : {}),
    ...(validated.value.isBackupEscalation ? { isBackupEscalation: true } : {}),
  };

  const profileChanged =
    target.name !== updated.name ||
    target.role !== updated.role ||
    target.phone !== updated.phone ||
    target.email !== updated.email ||
    Boolean(target.isPrimaryReceiptIssuer) !== Boolean(updated.isPrimaryReceiptIssuer) ||
    Boolean(target.isBackupEscalation) !== Boolean(updated.isBackupEscalation);

  const promotingPrimary = Boolean(updated.isPrimaryReceiptIssuer);

  const nextContacts = state.contacts.map((c) => {
    if (c.id === contactId) return updated;
    if (promotingPrimary && c.isPrimaryReceiptIssuer) {
      const { isPrimaryReceiptIssuer: _removed, ...rest } = c;
      return rest;
    }
    return c;
  });

  const action = profileChanged ? 'Stakeholder Contact Updated' : 'Contact Routing Updated';
  const summary = profileChanged
    ? `Updated stakeholder ${updated.name} (${updated.role}).`
    : `Updated notification preferences for ${updated.name} (${updated.role}).`;

  return {
    ok: true,
    contact: updated,
    state: {
      ...state,
      contacts: nextContacts,
      auditLogs: [
        makeContactAudit(
          state.property.managerName,
          contactId,
          action,
          summary,
          uid,
          profileChanged
            ? {
                previousValue: summarizeContact(target),
                newValue: summarizeContact(updated),
              }
            : undefined
        ),
        ...state.auditLogs,
      ],
    },
  };
}

export function applyStakeholderDelete(
  state: RentalAppState,
  contactId: string,
  uid: (prefix: string) => string
): StakeholderMutationResult {
  const target = state.contacts.find((c) => c.id === contactId);
  if (!target) {
    return { ok: false, error: 'Stakeholder contact not found.' };
  }
  if (state.contacts.length <= 1) {
    return {
      ok: false,
      error: 'At least one stakeholder contact must remain in the directory.',
    };
  }

  return {
    ok: true,
    contact: target,
    state: {
      ...state,
      contacts: state.contacts.filter((c) => c.id !== contactId),
      auditLogs: [
        makeContactAudit(
          state.property.managerName,
          contactId,
          'Stakeholder Contact Removed',
          `Removed stakeholder ${target.name} (${target.role}).`,
          uid,
          { previousValue: summarizeContact(target) }
        ),
        ...state.auditLogs,
      ],
    },
  };
}

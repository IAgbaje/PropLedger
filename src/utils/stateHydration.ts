import { SEED_STATE } from '../data/seedData';
import type { RentalAppState, Tenant } from '../types/rental';
import { hydrateLegacyExpense, hydrateLegacyMaintenance } from './expensesMaintenance';

export function isSyntheticSeedPhone(phone?: string): boolean {
  if (!phone) return false;
  return /^\+234\s*803\s*101\s*20\d{2}$/.test(phone.trim());
}

export function isSyntheticSeedEmail(email?: string): boolean {
  if (!email) return false;
  return /@(agbasaffys|adebayocourt)\.ng$/i.test(email.trim());
}

export function stripSyntheticTenantContacts(tenants: Tenant[]): {
  tenants: Tenant[];
  cleanedCount: number;
} {
  let cleanedCount = 0;
  const nextTenants = tenants.map((t) => {
    const clearPhone = isSyntheticSeedPhone(t.phone);
    const clearEmail = isSyntheticSeedEmail(t.email);
    if (!clearPhone && !clearEmail) return t;
    cleanedCount += 1;
    return {
      ...t,
      phone: clearPhone ? '' : t.phone,
      email: clearEmail ? '' : t.email,
    };
  });
  return { tenants: nextTenants, cleanedCount };
}

export function normalizeViewerEmailList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const normalized = item.trim().toLowerCase().slice(0, 254);
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
    if (out.length >= 25) break;
  }
  return out;
}

export function hydrateRentalState(
  raw: Partial<RentalAppState> | null | undefined,
  options?: { viewerOnly?: boolean }
): RentalAppState {
  const viewerOnly = Boolean(options?.viewerOnly);
  const unitsForBase =
    raw && Array.isArray(raw.units) && raw.units.length > 0 ? raw.units : SEED_STATE.units;

  if (!raw || typeof raw !== 'object') {
    const baseTenants = stripSyntheticTenantContacts(SEED_STATE.tenants).tenants;
    return {
      ...SEED_STATE,
      viewerEmails: [],
      tenants: viewerOnly
        ? baseTenants.map((t) => ({ ...t, phone: '', email: '', notes: undefined }))
        : baseTenants,
      expenses: viewerOnly
        ? []
        : SEED_STATE.expenses.map((e) => hydrateLegacyExpense(e, unitsForBase)),
      maintenance: viewerOnly
        ? []
        : SEED_STATE.maintenance.map((m) => hydrateLegacyMaintenance(m, unitsForBase)),
      notifications: viewerOnly ? [] : SEED_STATE.notifications,
      smsTemplates: viewerOnly ? [] : SEED_STATE.smsTemplates,
      commitments: viewerOnly ? [] : SEED_STATE.commitments,
      commissions: viewerOnly ? [] : SEED_STATE.commissions,
      commissionPayouts: viewerOnly ? [] : SEED_STATE.commissionPayouts,
      contacts: viewerOnly ? [] : SEED_STATE.contacts,
      auditLogs: viewerOnly ? [] : SEED_STATE.auditLogs,
    };
  }

  const rawProp = raw.property ?? ({} as Partial<RentalAppState['property']>);
  const migratedPropName =
    rawProp.name === 'Adebayo Court — Phase 1'
      ? "AgbaSaffy's Court"
      : rawProp.name || SEED_STATE.property.name;

  const isLegacyManager =
    rawProp.managerName === 'Ibrahim Agbaje' || !rawProp.managerName;
  const migratedManagerName =
    rawProp.managerName === 'Ibrahim Agbaje'
      ? 'Ibraheem Agbaje'
      : rawProp.managerName || SEED_STATE.property.managerName;
  const migratedManagerEmail =
    isLegacyManager &&
    (!rawProp.managerEmail || rawProp.managerEmail === 'ibrahim.agbaje@adebayocourt.ng')
      ? 'theibraheemagbaje@gmail.com'
      : rawProp.managerEmail || SEED_STATE.property.managerEmail;

  const migrateActorText = (text?: string) => {
    if (!text) return text;
    return text
      .replace(/Adebayo Court — Phase 1/g, "AgbaSaffy's Court")
      .replace(/Ibrahim Agbaje/g, 'Ibraheem Agbaje');
  };

  const baseTenants = stripSyntheticTenantContacts(
    Array.isArray(raw.tenants) ? raw.tenants : SEED_STATE.tenants
  ).tenants;
  const hydratedTenants = viewerOnly
    ? baseTenants.map((t) => ({ ...t, phone: '', email: '', notes: undefined }))
    : baseTenants;

  const hydratedExpenses = viewerOnly
    ? []
    : (Array.isArray(raw.expenses) ? raw.expenses : SEED_STATE.expenses).map((e) =>
        hydrateLegacyExpense(e, unitsForBase)
      );
  const hydratedMaintenance = viewerOnly
    ? []
    : (Array.isArray(raw.maintenance) ? raw.maintenance : SEED_STATE.maintenance).map((m) =>
        hydrateLegacyMaintenance(m, unitsForBase)
      );

  return {
    ...SEED_STATE,
    ...raw,
    viewerEmails: normalizeViewerEmailList(raw.viewerEmails),
    tenants: hydratedTenants,
    property: {
      ...SEED_STATE.property,
      ...rawProp,
      name: migratedPropName,
      managerName: migratedManagerName,
      managerEmail: migratedManagerEmail,
    },
    settings: {
      ...SEED_STATE.settings,
      ...(raw.settings ?? {}),
      customPaymentCategories: Array.isArray(raw.settings?.customPaymentCategories)
        ? raw.settings.customPaymentCategories
        : SEED_STATE.settings.customPaymentCategories ?? [],
    },
    smsTemplates: viewerOnly
      ? []
      : Array.isArray(raw.smsTemplates) && raw.smsTemplates.length > 0
      ? raw.smsTemplates
      : SEED_STATE.smsTemplates,
    expenses: hydratedExpenses,
    maintenance: hydratedMaintenance,
    notifications: viewerOnly
      ? []
      : Array.isArray(raw.notifications)
      ? raw.notifications.map((n) => ({
          ...n,
          subject: migrateActorText(n.subject),
          messageBody: migrateActorText(n.messageBody) ?? '',
        }))
      : SEED_STATE.notifications,
    commitments: viewerOnly
      ? []
      : Array.isArray(raw.commitments)
      ? raw.commitments
      : SEED_STATE.commitments,
    commissions: viewerOnly
      ? []
      : Array.isArray(raw.commissions)
      ? raw.commissions
      : SEED_STATE.commissions,
    commissionPayouts: viewerOnly
      ? []
      : Array.isArray(raw.commissionPayouts)
      ? raw.commissionPayouts
      : SEED_STATE.commissionPayouts,
    contacts: viewerOnly
      ? []
      : Array.isArray(raw.contacts)
      ? raw.contacts
      : SEED_STATE.contacts,
    auditLogs: viewerOnly
      ? []
      : Array.isArray(raw.auditLogs)
      ? raw.auditLogs.map((a) => ({
          ...a,
          actor: migrateActorText(a.actor) ?? a.actor,
          summary: migrateActorText(a.summary) ?? a.summary,
        }))
      : SEED_STATE.auditLogs,
  };
}

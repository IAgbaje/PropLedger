import { getUnitDisplayType, inferApartmentCategoryFromUnitType } from '../data/unitStructures';
import type {
  ApartmentCategory,
  ReceiptRequest,
  ReceiptRequestStatus,
  RentalAppState,
  RentCycle,
  UnitOccupancyStatus,
} from '../types/rental';
import { formatTenantName } from './format';
import {
  buildNextRentDueSchedule,
  type NextRentDueItem,
  type NextRentDueUrgency,
} from './multiYearArrears';
import { getObligationTranches } from './paymentReconciliation';
import type { ComputedObligation } from './rentalEngine';

export interface ViewerRentCycleStatus {
  periodLabel: string;
  dueDate: string;
  expectedAmount: number;
  amountPaid: number;
  amountOutstanding: number;
  progressPct: number;
  trancheCount: number;
  trancheDates: string[];
  status: 'Paid / Settled' | 'Partially Paid' | 'Unpaid';
}

export interface ViewerUnitRow {
  unitId: string;
  unitCode: string;
  unitName: string;
  floorOrWing: string;
  apartmentCategory: ApartmentCategory;
  displayType: string;
  features: string[];
  occupancyStatus: UnitOccupancyStatus;
  occupantId: string | null;
  occupantDisplayName: string;
  occupantAlias?: string;
  rentCycle?: RentCycle;
  leasePeriod?: string;
  agreedRent?: number;
  totalOwed: number;
  rentOwed: number;
  securityLevyOwed: number;
  otherOwed: number;
  overdueCount: number;
  unpaidPeriods: string[];
  arrearsLabel: 'Settled' | 'Owing' | 'Overdue' | 'Vacant';
  latestReceiptStatus: ReceiptRequestStatus | 'No Payments';
  latestReceiptNumber?: string;
  latestReceiptDate?: string;
  latestPaymentDate?: string;
  nextRentDueDate?: string;
  daysUntilNextRent?: number;
  nextRentPeriodLabel?: string;
  nextRentExpectedAmount?: number;
  nextRentPaidAmount?: number;
  nextRentRemainingAmount?: number;
  nextRentProgressPct?: number;
  nextRentTrancheCount?: number;
  nextRentUrgency?: NextRentDueUrgency;
  nextRentSource?: NextRentDueItem['source'];
  rentCycleStatuses: ViewerRentCycleStatus[];
}

export interface ViewerArrearsRow {
  tenantId: string;
  tenantDisplayName: string;
  tenantAlias?: string;
  unitId: string;
  unitCode: string;
  unitName: string;
  apartmentCategory: ApartmentCategory;
  displayType: string;
  rentOwed: number;
  securityLevyOwed: number;
  otherOwed: number;
  totalOwed: number;
  overdueAmount: number;
  maxDaysPastDue: number;
  unpaidPeriods: string[];
  isOverdue: boolean;
}

export interface ViewerReceiptRow {
  receiptId: string;
  paymentId: string;
  paymentRef: string;
  unitId: string;
  unitCode: string;
  unitName: string;
  tenantId: string;
  tenantDisplayName: string;
  tenantAlias?: string;
  amount: number;
  datePaid: string;
  periodCovered: string;
  status: ReceiptRequestStatus;
  isIssued: boolean;
  officialReceiptNumber?: string;
  issuedDate?: string;
  remainingBalanceAtPayment: number;
}

export interface ViewerPortfolioSummary {
  kpis: {
    totalUnits: number;
    occupiedUnits: number;
    vacantUnits: number;
    maintenanceUnits: number;
    owingTenantsCount: number;
    overdueTenantsCount: number;
    totalArrearsAmount: number;
    rentArrearsAmount: number;
    levyArrearsAmount: number;
    otherArrearsAmount: number;
    totalReceiptRecords: number;
    issuedReceiptsCount: number;
    pendingReceiptsCount: number;
    overdueReceiptsCount: number;
    dueWithin30DaysCount: number;
    dueWithin90DaysCount: number;
    overdueRentCyclesCount: number;
    nextUpcomingDueDate?: string;
    nextUpcomingUnitCode?: string;
    nextUpcomingDays?: number;
  };
  units: ViewerUnitRow[];
  arrears: ViewerArrearsRow[];
  receipts: ViewerReceiptRow[];
  upcomingDues: NextRentDueItem[];
}

export function normalizeViewerEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidViewerEmail(raw: string): boolean {
  const email = normalizeViewerEmail(raw);
  return email.length >= 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validateViewerEmailList(emails: string[]): {
  ok: boolean;
  emails: string[];
  error?: string;
} {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of emails) {
    const normalized = normalizeViewerEmail(raw);
    if (!normalized) continue;
    if (!isValidViewerEmail(normalized)) {
      return { ok: false, emails: [], error: `Enter a valid email address (${raw}).` };
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    cleaned.push(normalized);
  }
  if (cleaned.length > 25) {
    return { ok: false, emails: [], error: 'Maximum of 25 read-only viewer accounts supported.' };
  }
  return { ok: true, emails: cleaned };
}

export function buildViewerPortfolioSummary(
  state: RentalAppState,
  computedObligations: ComputedObligation[],
  effectiveReceipts: ReceiptRequest[]
): ViewerPortfolioSummary {
  const tenantById = new Map(state.tenants.map((t) => [t.id, t]));
  const unitById = new Map(state.units.map((u) => [u.id, u]));

  const upcomingDues = buildNextRentDueSchedule(
    state.agreements,
    computedObligations,
    state.units,
    state.tenants,
    state.payments,
    state.referenceDate
  );
  const nextDueByUnitId = new Map(upcomingDues.map((d) => [d.unitId, d]));

  const nonCancelledReceipts = effectiveReceipts
    .filter((r) => r.status !== 'Cancelled')
    .sort((a, b) => (b.datePaid || b.createdAt).localeCompare(a.datePaid || a.createdAt));

  const latestReceiptByUnitId = new Map<string, ReceiptRequest>();
  for (const req of nonCancelledReceipts) {
    if (!latestReceiptByUnitId.has(req.unitId)) {
      latestReceiptByUnitId.set(req.unitId, req);
    }
  }

  const units: ViewerUnitRow[] = state.units.map((unit) => {
    const activeAgreement =
      state.agreements.find((a) => a.unitId === unit.id && a.status === 'Active') ||
      state.agreements.find((a) => a.unitId === unit.id && a.status === 'Draft');
    const occupant = activeAgreement ? tenantById.get(activeAgreement.tenantId) : undefined;

    const matchingObligations = computedObligations.filter((co) => {
      if (co.obligation.unitId !== unit.id) return false;
      if (occupant) {
        return co.obligation.tenantId === occupant.id && co.amountOutstanding > 0;
      }
      return co.amountOutstanding > 0;
    });

    const unitRentCycles = computedObligations
      .filter((co) => {
        if (co.obligation.unitId !== unit.id || co.obligation.chargeType !== 'Rent') return false;
        if (occupant) return co.obligation.tenantId === occupant.id;
        return true;
      })
      .slice()
      .sort((a, b) => a.obligation.dueDate.localeCompare(b.obligation.dueDate))
      .map((co): ViewerRentCycleStatus => {
        const tranches = getObligationTranches(co.obligation.id, state.payments, state.obligations);
        const expected = co.obligation.originalAmount;
        const progressPct =
          expected > 0 ? Math.min(100, Math.round((co.amountAllocated / expected) * 100)) : 0;
        return {
          periodLabel: co.obligation.rentalPeriodLabel,
          dueDate: co.obligation.dueDate,
          expectedAmount: expected,
          amountPaid: co.amountAllocated,
          amountOutstanding: co.amountOutstanding,
          progressPct,
          trancheCount: tranches.length,
          trancheDates: tranches.map((t) => t.dateReceived),
          status: co.settlementPosition,
        };
      });

    let rentOwed = 0;
    let securityLevyOwed = 0;
    let otherOwed = 0;
    let overdueCount = 0;
    const unpaidPeriods: string[] = [];

    for (const co of matchingObligations) {
      if (co.obligation.chargeType === 'Rent') rentOwed += co.amountOutstanding;
      else if (co.obligation.chargeType === 'Security Levy')
        securityLevyOwed += co.amountOutstanding;
      else otherOwed += co.amountOutstanding;

      if (co.dueDatePosition === 'Overdue') overdueCount += 1;
      if (co.obligation.rentalPeriodLabel && !unpaidPeriods.includes(co.obligation.rentalPeriodLabel)) {
        unpaidPeriods.push(co.obligation.rentalPeriodLabel);
      }
    }

    const totalOwed = rentOwed + securityLevyOwed + otherOwed;
    const latestReceipt =
      (occupant
        ? nonCancelledReceipts.find(
            (r) => r.unitId === unit.id && r.tenantId === occupant.id
          )
        : undefined) || latestReceiptByUnitId.get(unit.id);

    const arrearsLabel: ViewerUnitRow['arrearsLabel'] =
      !occupant && totalOwed <= 0
        ? 'Vacant'
        : overdueCount > 0
        ? 'Overdue'
        : totalOwed > 0
        ? 'Owing'
        : 'Settled';

    const occupantDisplayName = occupant
      ? formatTenantName(occupant)
      : unit.occupancyStatus === 'Under Maintenance'
      ? 'Under Maintenance'
      : 'Vacant Unit';

    const nextDue = nextDueByUnitId.get(unit.id);

    return {
      unitId: unit.id,
      unitCode: unit.code,
      unitName: unit.name,
      floorOrWing: unit.floorOrWing,
      apartmentCategory:
        unit.apartmentCategory || inferApartmentCategoryFromUnitType(unit.type),
      displayType: getUnitDisplayType(unit),
      features: unit.features ? [...unit.features] : [],
      occupancyStatus: unit.occupancyStatus,
      occupantId: occupant?.id ?? null,
      occupantDisplayName,
      occupantAlias: occupant?.alias || undefined,
      rentCycle: activeAgreement?.rentCycle,
      leasePeriod: activeAgreement
        ? `${activeAgreement.startDate} – ${activeAgreement.endDate}`
        : undefined,
      agreedRent: activeAgreement?.agreedRent,
      totalOwed,
      rentOwed,
      securityLevyOwed,
      otherOwed,
      overdueCount,
      unpaidPeriods,
      arrearsLabel,
      latestReceiptStatus: latestReceipt ? latestReceipt.status : 'No Payments',
      latestReceiptNumber: latestReceipt?.officialReceiptNumber || undefined,
      latestReceiptDate: latestReceipt?.issuedDate || undefined,
      latestPaymentDate: latestReceipt?.datePaid || undefined,
      nextRentDueDate: nextDue?.dueDate,
      daysUntilNextRent: nextDue?.daysUntilDue,
      nextRentPeriodLabel: nextDue?.periodLabel,
      nextRentExpectedAmount: nextDue?.expectedAmount,
      nextRentPaidAmount: nextDue?.amountPaid,
      nextRentRemainingAmount: nextDue?.amountRemaining,
      nextRentProgressPct: nextDue?.progressPct,
      nextRentTrancheCount: nextDue?.trancheCount,
      nextRentUrgency: nextDue?.urgency,
      nextRentSource: nextDue?.source,
      rentCycleStatuses: unitRentCycles,
    };
  });

  // Aggregate who owes by (tenantId, unitId) so multi-year rent/levy arrears are crystal clear
  const arrearsMap = new Map<string, ViewerArrearsRow>();
  for (const co of computedObligations) {
    if (co.amountOutstanding <= 0) continue;
    const tenant = tenantById.get(co.obligation.tenantId);
    const unit = unitById.get(co.obligation.unitId);
    if (!tenant || !unit) continue;

    const key = `${tenant.id}::${unit.id}`;
    const existing = arrearsMap.get(key) ?? {
      tenantId: tenant.id,
      tenantDisplayName: formatTenantName(tenant),
      tenantAlias: tenant.alias || undefined,
      unitId: unit.id,
      unitCode: unit.code,
      unitName: unit.name,
      apartmentCategory:
        unit.apartmentCategory || inferApartmentCategoryFromUnitType(unit.type),
      displayType: getUnitDisplayType(unit),
      rentOwed: 0,
      securityLevyOwed: 0,
      otherOwed: 0,
      totalOwed: 0,
      overdueAmount: 0,
      maxDaysPastDue: 0,
      unpaidPeriods: [],
      isOverdue: false,
    };

    if (co.obligation.chargeType === 'Rent') existing.rentOwed += co.amountOutstanding;
    else if (co.obligation.chargeType === 'Security Levy')
      existing.securityLevyOwed += co.amountOutstanding;
    else existing.otherOwed += co.amountOutstanding;

    existing.totalOwed += co.amountOutstanding;
    if (co.dueDatePosition === 'Overdue') {
      existing.overdueAmount += co.amountOutstanding;
      existing.isOverdue = true;
      existing.maxDaysPastDue = Math.max(existing.maxDaysPastDue, co.daysPastDue);
    }
    if (
      co.obligation.rentalPeriodLabel &&
      !existing.unpaidPeriods.includes(co.obligation.rentalPeriodLabel)
    ) {
      existing.unpaidPeriods.push(co.obligation.rentalPeriodLabel);
    }
    arrearsMap.set(key, existing);
  }

  const arrears = Array.from(arrearsMap.values()).sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return b.totalOwed - a.totalOwed;
  });

  const receipts: ViewerReceiptRow[] = nonCancelledReceipts.map((req) => {
    const tenant = tenantById.get(req.tenantId);
    const unit = unitById.get(req.unitId);
    return {
      receiptId: req.id,
      paymentId: req.paymentId,
      paymentRef: req.paymentRef,
      unitId: req.unitId,
      unitCode: unit?.code || 'Unit',
      unitName: unit?.name || 'Unit',
      tenantId: req.tenantId,
      tenantDisplayName: tenant ? formatTenantName(tenant) : 'Tenant',
      tenantAlias: tenant?.alias || undefined,
      amount: req.amount,
      datePaid: req.datePaid,
      periodCovered: req.rentalPeriodCovered,
      status: req.status,
      isIssued: req.status === 'Issued',
      officialReceiptNumber: req.officialReceiptNumber || undefined,
      issuedDate: req.issuedDate || undefined,
      remainingBalanceAtPayment: req.remainingBalanceAtPayment,
    };
  });

  const occupiedUnits = state.units.filter((u) => u.occupancyStatus === 'Occupied').length;
  const vacantUnits = state.units.filter((u) => u.occupancyStatus === 'Vacant').length;
  const maintenanceUnits = state.units.filter(
    (u) => u.occupancyStatus === 'Under Maintenance'
  ).length;

  const rentArrearsAmount = arrears.reduce((sum, r) => sum + r.rentOwed, 0);
  const levyArrearsAmount = arrears.reduce((sum, r) => sum + r.securityLevyOwed, 0);
  const otherArrearsAmount = arrears.reduce((sum, r) => sum + r.otherOwed, 0);
  const issuedReceiptsCount = receipts.filter((r) => r.isIssued).length;
  const overdueReceiptsCount = receipts.filter((r) => r.status === 'Overdue').length;
  const pendingReceiptsCount = receipts.filter((r) => !r.isIssued).length;

  const dueWithin30DaysCount = upcomingDues.filter(
    (d) => d.daysUntilDue >= 0 && d.daysUntilDue <= 30
  ).length;
  const dueWithin90DaysCount = upcomingDues.filter(
    (d) => d.daysUntilDue >= 0 && d.daysUntilDue <= 90
  ).length;
  const overdueRentCyclesCount = upcomingDues.filter((d) => d.daysUntilDue < 0).length;
  const earliestUpcoming = upcomingDues.find((d) => d.daysUntilDue >= 0);

  return {
    kpis: {
      totalUnits: state.units.length,
      occupiedUnits,
      vacantUnits,
      maintenanceUnits,
      owingTenantsCount: arrears.length,
      overdueTenantsCount: arrears.filter((a) => a.isOverdue).length,
      totalArrearsAmount: rentArrearsAmount + levyArrearsAmount + otherArrearsAmount,
      rentArrearsAmount,
      levyArrearsAmount,
      otherArrearsAmount,
      totalReceiptRecords: receipts.length,
      issuedReceiptsCount,
      pendingReceiptsCount,
      overdueReceiptsCount,
      dueWithin30DaysCount,
      dueWithin90DaysCount,
      overdueRentCyclesCount,
      nextUpcomingDueDate: earliestUpcoming?.dueDate,
      nextUpcomingUnitCode: earliestUpcoming?.unitCode,
      nextUpcomingDays: earliestUpcoming?.daysUntilDue,
    },
    units,
    arrears,
    receipts,
    upcomingDues,
  };
}

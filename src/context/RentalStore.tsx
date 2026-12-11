import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SEED_STATE } from '../data/seedData';
import { normalizeFeaturesList, syncLegacyUnitType } from '../data/unitStructures';
import type {
  AgeingBucket,
  Agreement,
  ApartmentCategory,
  AuditLogEntry,
  BehaviourIndicator,
  CommissionPayout,
  CommissionRecord,
  MaintenanceRecord,
  NotificationRecord,
  ObligationChargeType,
  Payment,
  PaymentAllocation,
  PaymentCategoryDefinition,
  PaymentCommitment,
  PaymentMethod,
  PropertyExpense,
  PropertyProfile,
  ReceiptRequest,
  RentalAppState,
  RentalObligation,
  RentCycle,
  SmsTemplate,
  StakeholderContact,
  StakeholderRole,
  SystemSettings,
  Tenant,
  Unit,
  UnitOccupancyStatus,
  UnitType,
  WorkspaceRole,
} from '../types/rental';
import { sendEmailViaSmtp, sendSmsViaGateway } from '../utils/emailClient';
import { formatTenantName } from '../utils/format';
import { isScheduleDue, isWithinQuietHours } from '../utils/messaging';
import { getSmsRecordCostNaira, getSmsRecordUnits } from '../utils/smsAnalytics';
import {
  calculateCommissionOnAllocations,
  checkDuplicateBankReference,
  computeEffectiveReceiptStatus,
  computeObligation,
  computeTenantBehaviour,
  diffDays,
  evaluateCommitmentStatus,
  hasOverlappingActiveAgreement,
  type ComputedObligation,
  type ParsedPaymentImportRow,
  type ParsedTenancyRow,
} from '../utils/rentalEngine';
import {
  ensureUserAndWorkspace,
  ensureViewerProjectionSynced,
  findSharedWorkspaceForViewer,
  loadWorkspaceFromFirestore,
  seedWorkspaceSubcollections,
  syncWorkspaceDeltaToFirestore,
} from '../lib/firestoreLedger';
import { hydrateRentalState, stripSyntheticTenantContacts } from '../utils/stateHydration';
import {
  applyEditExpense,
  applyEditMaintenance,
  applyRecordMaintenanceWithOptionalExpense,
  buildValidatedExpenseFields,
  computeExpenseBreakdown,
  resolveExpenseCategoryLabel,
  type ExpenseMutationInput,
  type MaintenanceMutationInput,
} from '../utils/expensesMaintenance';
import {
  applyTenantDelete,
  applyTenantEdit,
  applyUnitDelete,
  applyUnitEditAndOccupant,
  type TenantEditPayload,
  type UnitEditAndOccupantPayload,
} from '../utils/portfolioEdits';
import {
  applyCreateCycleObligation,
  applyPaymentDelete,
  applyPaymentEdit,
  applyPaymentReversal,
  applyRestoreReversedPayment,
  deriveRentYearLabel,
  doesObligationMatchCycle,
  normalizeTimeReceived,
  syncTouchedObligationsSettlement,
  type CreateCycleObligationPayload,
  type PaymentEditPayload,
} from '../utils/paymentReconciliation';
import { formatCloudSyncError, type CloudSyncErrorSummary } from '../lib/firestoreError';
import {
  parseWorkspaceUrlParams,
  resolveViewerAccessDecision,
  type ViewerAccessStatus,
} from '../utils/viewerAccess';
import {
  buildViewerPortfolioSummary,
  isValidViewerEmail,
  normalizeViewerEmail,
  type ViewerPortfolioSummary,
} from '../utils/viewerSummary';
import { useIntegrations } from './IntegrationContext';
import type { NavTab } from '../utils/headerActions';
import {
  applyStakeholderCreate,
  applyStakeholderDelete,
  applyStakeholderUpdate,
  type StakeholderInput,
} from '../utils/stakeholderContacts';

export type { NavTab };

const STORAGE_KEY = 'propledger_rms_state_v2';

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeAudit(
  actor: string,
  entityType: AuditLogEntry['entityType'],
  entityId: string,
  action: string,
  summary: string,
  opts?: { previousValue?: string; newValue?: string; reason?: string }
): AuditLogEntry {
  return {
    id: uid('aud'),
    timestamp: new Date().toISOString(),
    actor,
    entityType,
    entityId,
    action,
    summary,
    ...opts,
  };
}

export interface EvaluatedCommitment {
  commitment: PaymentCommitment;
  effectiveStatus: PaymentCommitment['status'];
  amountPaidTowardsObligations: number;
}

export interface SummaryMetrics {
  expectedRent: number;
  rentCollected: number;
  outstandingRent: number;
  totalChargesExpected: number;
  totalChargesCollected: number;
  totalOutstanding: number;
  overdueTenantCount: number;
  pendingReceiptCount: number;
  overdueReceiptCount: number;
  openCommitmentCount: number;
  breachedCommitmentCount: number;
  commissionAccrued: number;
  commissionPaid: number;
  commissionOutstanding: number;
  propertyOperatingExpenses: number;
  propertyOperatingExpenseCount: number;
  nonPropertyOutgoings: number;
  nonPropertyOutgoingCount: number;
  totalExpenses: number;
}

export interface AgeingBucketSummary {
  bucket: AgeingBucket;
  count: number;
  amount: number;
}

export interface CustomRecipientDraft {
  name: string;
  email?: string;
  phone?: string;
  role: StakeholderRole | 'Tenant' | 'Custom';
  tenantId?: string;
  unitCode?: string;
}

export interface ComposerPrefill {
  directoryRecipientIds?: string[];
  customRecipients?: CustomRecipientDraft[];
  channelMode?: 'Email' | 'SMS' | 'Both';
  subject?: string;
  emailBody?: string;
  smsBody?: string;
  linkedTenantId?: string;
  scheduleMode?: 'now' | 'later';
  scheduledAtLocal?: string;
  intent?: string;
}

interface RentalContextValue {
  state: RentalAppState;
  workspaceRole: WorkspaceRole;
  activeWorkspaceId: string | null;
  requestedSharedWorkspaceId: string | null;
  viewerAccessStatus: ViewerAccessStatus;
  viewerAccessError: string | null;
  canToggleViewerPreview: boolean;
  openOwnWorkspace: () => void;
  viewerPreviewMode: boolean;
  setViewerPreviewMode: (enabled: boolean) => void;
  isReadOnlyViewer: boolean;
  viewerSummary: ViewerPortfolioSummary;
  cloudSyncError: CloudSyncErrorSummary | null;
  isRetryingCloudSync: boolean;
  clearCloudSyncError: () => void;
  retryCloudSync: () => Promise<void>;
  computedObligations: ComputedObligation[];
  effectiveReceipts: ReceiptRequest[];
  evaluatedCommitments: EvaluatedCommitment[];
  tenantBehaviours: Record<string, BehaviourIndicator>;
  summaryMetrics: SummaryMetrics;
  ageingSummary: AgeingBucketSummary[];
  dueScheduledNotifications: NotificationRecord[];
  scheduledCount: number;
  // Navigation helper
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedTenantIdForDrawer: string | null;
  setSelectedTenantIdForDrawer: (id: string | null) => void;
  openRecordPaymentModal: boolean;
  setOpenRecordPaymentModal: (open: boolean) => void;
  preselectedTenantForPayment: string | null;
  setPreselectedTenantForPayment: (tenantId: string | null) => void;
  preselectedObligationIdForPayment: string | null;
  setPreselectedObligationIdForPayment: (obligationId: string | null) => void;
  editingPaymentId: string | null;
  setEditingPaymentId: (paymentId: string | null) => void;
  // Composer modal helpers
  composerOpen: boolean;
  setComposerOpen: (open: boolean) => void;
  composerPrefill: ComposerPrefill | null;
  openComposerFor: (prefill?: ComposerPrefill) => void;
  // Calendar Sync modal helpers
  calendarSyncOpen: boolean;
  calendarSyncTenantId: string | null;
  openCalendarSyncFor: (tenantId?: string) => void;
  closeCalendarSync: () => void;
  logAuditEvent: (
    entityType: AuditLogEntry['entityType'],
    entityId: string,
    action: string,
    summary: string
  ) => void;
  // Actions
  createUnit: (input: {
    code: string;
    name: string;
    type: UnitType;
    apartmentCategory?: ApartmentCategory;
    apartmentType?: string;
    features?: string[];
    floorOrWing: string;
    occupancyStatus: UnitOccupancyStatus;
    notes?: string;
  }) => { ok: boolean; error?: string };
  updateUnitStatus: (unitId: string, status: UnitOccupancyStatus, notes?: string) => void;
  updateUnitDetailsAndOccupant: (
    unitId: string,
    payload: UnitEditAndOccupantPayload
  ) => { ok: boolean; error?: string };
  deleteUnit: (unitId: string) => { ok: boolean; error?: string };
  createTenant: (input: {
    firstName: string;
    lastName: string;
    alias?: string;
    phone: string;
    email: string;
    notes?: string;
  }) => { ok: boolean; tenantId?: string; error?: string };
  updateTenant: (
    tenantId: string,
    patch: Partial<Pick<Tenant, 'firstName' | 'lastName' | 'alias' | 'phone' | 'email' | 'notes' | 'archived'>>
  ) => void;
  updateTenantDetailsAndOccupancy: (
    tenantId: string,
    payload: TenantEditPayload
  ) => { ok: boolean; error?: string };
  deleteTenant: (tenantId: string) => { ok: boolean; error?: string };
  toggleTenantNotificationPause: (tenantId: string, paused: boolean, reason: string) => void;
  overrideTenantBehaviour: (
    tenantId: string,
    indicator: BehaviourIndicator | undefined,
    reason: string
  ) => void;
  createAgreement: (input: {
    tenantId: string;
    unitId: string;
    rentCycle: RentCycle;
    agreedRent: number;
    securityLevy: number;
    startDate: string;
    endDate: string;
    dueDate: string;
    rentalPeriodLabel: string;
    exceptionNote?: string;
  }) => { ok: boolean; error?: string };
  renewAgreement: (input: {
    previousAgreementId: string;
    agreedRent: number;
    securityLevy: number;
    rentCycle: RentCycle;
    startDate: string;
    endDate: string;
    dueDate: string;
    rentalPeriodLabel: string;
  }) => { ok: boolean; error?: string };
  toggleObligationReview: (obligationId: string, underReview: boolean, reason: string) => void;
  recordPayment: (input: {
    tenantId: string;
    agreementId: string;
    amount: number;
    dateReceived: string;
    timeReceived?: string;
    method: PaymentMethod;
    bankReference: string;
    rentYearCovered?: string;
    allocations: PaymentAllocation[];
    notes: string;
    simulateNotificationFailure?: boolean;
    inlineObligation?: {
      chargeType: ObligationChargeType;
      categoryId?: string;
      categoryLabel?: string;
      commissionEligible?: boolean;
      cycleYear: string;
      rentalPeriodLabel: string;
      originalAmount: number;
      dueDate: string;
    };
  }) => {
    ok: boolean;
    paymentId?: string;
    systemRef?: string;
    createdNotifications?: NotificationRecord[];
    error?: string;
    duplicateWarning?: boolean;
  };
  editPayment: (
    paymentId: string,
    payload: PaymentEditPayload
  ) => { ok: boolean; error?: string; duplicateWarning?: boolean };
  createCycleObligation: (
    payload: CreateCycleObligationPayload
  ) => { ok: boolean; error?: string; createdObligationIds?: string[]; rentObligationId?: string };
  reversePayment: (paymentId: string, reason: string) => { ok: boolean; error?: string };
  restorePayment: (
    paymentId: string,
    reason?: string
  ) => {
    ok: boolean;
    error?: string;
    duplicateWarning?: boolean;
    capacityAdjustedWarning?: string;
  };
  deletePayment: (paymentId: string, reason?: string) => { ok: boolean; error?: string };
  acknowledgeReceipt: (receiptId: string, note: string) => void;
  issueReceipt: (
    receiptId: string,
    officialReceiptNumber: string,
    issuedDate: string,
    evidenceNote: string
  ) => void;
  cancelReceipt: (receiptId: string, reason: string) => void;
  retryNotification: (notificationId: string, forceSucceed?: boolean) => void;
  appendNotifications: (
    records: NotificationRecord[],
    auditAction?: string,
    auditSummary?: string
  ) => void;
  updateNotificationRecord: (
    notificationId: string,
    patch: Partial<NotificationRecord>,
    auditAction?: string,
    auditSummary?: string
  ) => void;
  cancelScheduledNotification: (notificationId: string, reason?: string) => void;
  rescheduleNotification: (
    notificationId: string,
    scheduledAtIso: string,
    overrideQuietHours?: boolean
  ) => void;
  runScheduledReminders: () => { createdCount: number; message: string };
  recordCommitment: (input: {
    tenantId: string;
    obligationIds: string[];
    promisedAmount: number;
    promisedDate: string;
    notes: string;
  }) => { ok: boolean; error?: string };
  extendCommitment: (commitmentId: string, newDate: string, reason: string) => void;
  cancelCommitment: (commitmentId: string, reason: string) => void;
  recordCommissionPayout: (input: {
    amount: number;
    payoutDate: string;
    reference: string;
    notes: string;
  }) => { ok: boolean; error?: string };
  recordExpense: (input: ExpenseMutationInput) => { ok: boolean; error?: string };
  editExpense: (expenseId: string, input: ExpenseMutationInput) => { ok: boolean; error?: string };
  recordMaintenance: (input: MaintenanceMutationInput) => { ok: boolean; error?: string };
  editMaintenance: (
    maintenanceId: string,
    input: MaintenanceMutationInput
  ) => { ok: boolean; error?: string };
  updateMaintenanceStatus: (
    id: string,
    status: MaintenanceRecord['status'],
    resolutionDetails?: string,
    cost?: number
  ) => void;
  commitTenancyImport: (
    rows: ParsedTenancyRow[],
    filename: string
  ) => { unitsCreated: number; tenantsCreated: number; agreementsCreated: number };
  commitPaymentImport: (
    rows: ParsedPaymentImportRow[],
    filename: string,
    createBackfillReceipts: boolean
  ) => { paymentsImported: number; skippedUnmatched: number; totalAmount: number };
  updateSettings: (patch: Partial<SystemSettings>, reason?: string) => void;
  updatePropertyProfile: (patch: Partial<PropertyProfile>) => void;
  addCustomPaymentCategory: (input: {
    label: string;
    defaultAmount?: number;
    commissionEligible: boolean;
  }) => { ok: boolean; category?: PaymentCategoryDefinition; error?: string };
  deleteCustomPaymentCategory: (categoryId: string) => void;
  cleanSampleTenantContacts: () => { cleanedCount: number };
  saveSmsTemplate: (
    input: Omit<SmsTemplate, 'id' | 'updatedAt'> & { id?: string }
  ) => { ok: boolean; id?: string; error?: string };
  deleteSmsTemplate: (templateId: string) => void;
  addContact: (contact: StakeholderInput) => { ok: boolean; error?: string };
  updateContact: (id: string, patch: Partial<StakeholderContact>) => { ok: boolean; error?: string };
  deleteContact: (id: string) => { ok: boolean; error?: string };
  addAuthorizedViewer: (email: string) => { ok: boolean; error?: string };
  removeAuthorizedViewer: (email: string) => { ok: boolean; error?: string };
  resetDemoData: () => void;
}

const RentalContext = createContext<RentalContextValue | null>(null);

export function RentalProvider({ children }: { children: React.ReactNode }) {
  const { status: integrationStatus, authReady, gmailUser } = useIntegrations();

  const [state, setState] = useState<RentalAppState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return hydrateRentalState(JSON.parse(saved) as Partial<RentalAppState>);
      }
    } catch {
      // ignore storage errors
    }
    return hydrateRentalState(SEED_STATE);
  });

  const initialUrlParams = useMemo(
    () =>
      parseWorkspaceUrlParams(
        typeof window !== 'undefined' ? window.location.search : ''
      ),
    []
  );

  const [requestedSharedWorkspaceId, setRequestedSharedWorkspaceId] = useState<string | null>(
    initialUrlParams.requestedSharedWorkspaceId
  );
  const [forceOwnWorkspace, setForceOwnWorkspace] = useState<boolean>(
    initialUrlParams.forceOwnWorkspace
  );
  const [checkedSharedLookup, setCheckedSharedLookup] = useState<boolean>(false);
  const [authorizedSharedWorkspaceId, setAuthorizedSharedWorkspaceId] = useState<string | null>(
    null
  );
  const [viewerAccessError, setViewerAccessError] = useState<string | null>(null);

  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>(() =>
    initialUrlParams.requestedSharedWorkspaceId && !initialUrlParams.forceOwnWorkspace
      ? 'viewer'
      : 'admin'
  );
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    initialUrlParams.requestedSharedWorkspaceId && !initialUrlParams.forceOwnWorkspace
      ? initialUrlParams.requestedSharedWorkspaceId
      : null
  );
  const [viewerPreviewMode, setViewerPreviewModeState] = useState<boolean>(
    initialUrlParams.requestedReadOnlyParam
  );

  const viewerDecision = useMemo(
    () =>
      resolveViewerAccessDecision({
        requestedSharedWorkspaceId,
        forceOwnWorkspace,
        authReady,
        signedInUid: gmailUser?.emailVerified ? gmailUser.uid : null,
        emailVerified: Boolean(gmailUser?.emailVerified),
        checkedSharedLookup,
        authorizedSharedWorkspaceId,
      }),
    [
      requestedSharedWorkspaceId,
      forceOwnWorkspace,
      authReady,
      gmailUser,
      checkedSharedLookup,
      authorizedSharedWorkspaceId,
    ]
  );

  const isReadOnlyViewer =
    workspaceRole === 'viewer' || viewerPreviewMode || viewerDecision.isExternalSharedTarget;
  const isReadOnlyRef = useRef<boolean>(isReadOnlyViewer);
  isReadOnlyRef.current = isReadOnlyViewer;

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedTenantIdForDrawer, setSelectedTenantIdForDrawer] = useState<string | null>(null);
  const [openRecordPaymentModal, setOpenRecordPaymentModal] = useState(false);
  const [preselectedTenantForPayment, setPreselectedTenantForPayment] = useState<string | null>(null);
  const [preselectedObligationIdForPayment, setPreselectedObligationIdForPayment] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerPrefill, setComposerPrefill] = useState<ComposerPrefill | null>(null);
  const [calendarSyncOpen, setCalendarSyncOpen] = useState(false);
  const [calendarSyncTenantId, setCalendarSyncTenantId] = useState<string | null>(null);
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());
  const [cloudSyncError, setCloudSyncError] = useState<CloudSyncErrorSummary | null>(null);
  const [isRetryingCloudSync, setIsRetryingCloudSync] = useState(false);
  const [hydrationRetryTick, setHydrationRetryTick] = useState(0);
  const dispatchingIdsRef = useRef<Set<string>>(new Set());

  const stateRef = useRef<RentalAppState>(state);
  stateRef.current = state;
  const hydratedUidRef = useRef<string | null>(null);
  const hydratedKeyRef = useRef<string | null>(null);
  const isHydratingCloudRef = useRef<boolean>(false);
  const lastSyncedStateRef = useRef<RentalAppState | null>(null);
  const lastCommittedCloudStateRef = useRef<RentalAppState | null>(null);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());

  const clearCloudSyncError = useCallback(() => {
    setCloudSyncError(null);
  }, []);

  const READ_ONLY_ERROR = 'Read-only view: administrative edits are disabled.';

  const setViewerPreviewMode = useCallback(
    (enabled: boolean) => {
      if (workspaceRole === 'viewer' || !viewerDecision.canToggleViewerPreview) return;
      setViewerPreviewModeState(enabled);
      if (enabled) {
        setSelectedTenantIdForDrawer(null);
        setOpenRecordPaymentModal(false);
        setEditingPaymentId(null);
        setComposerOpen(false);
        setCalendarSyncOpen(false);
      }
    },
    [workspaceRole, viewerDecision.canToggleViewerPreview]
  );

  const openOwnWorkspace = useCallback(() => {
    hydratedUidRef.current = null;
    hydratedKeyRef.current = null;
    lastSyncedStateRef.current = null;
    setForceOwnWorkspace(true);
    setRequestedSharedWorkspaceId(null);
    setCheckedSharedLookup(false);
    setAuthorizedSharedWorkspaceId(null);
    setViewerAccessError(null);
    setViewerPreviewModeState(false);
    setWorkspaceRole('admin');
    setActiveWorkspaceId(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('workspace');
      url.searchParams.delete('view');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history errors
    }
  }, []);

  const openComposerFor = useCallback((prefill?: ComposerPrefill) => {
    if (isReadOnlyRef.current) return;
    setComposerPrefill(prefill ?? null);
    setComposerOpen(true);
  }, []);

  const openCalendarSyncFor = useCallback((tenantId?: string) => {
    if (isReadOnlyRef.current) return;
    setCalendarSyncTenantId(tenantId ?? null);
    setCalendarSyncOpen(true);
  }, []);

  const closeCalendarSync = useCallback(() => {
    setCalendarSyncOpen(false);
  }, []);

  const logAuditEvent = useCallback(
    (
      entityType: AuditLogEntry['entityType'],
      entityId: string,
      action: string,
      summary: string
    ) => {
      if (isReadOnlyRef.current) return;
      setState((prev) => ({
        ...prev,
        auditLogs: [
          makeAudit(prev.property.managerName, entityType, entityId, action, summary),
          ...prev.auditLogs,
        ],
      }));
    },
    []
  );

  useEffect(() => {
    if (workspaceRole === 'viewer' || viewerDecision.isExternalSharedTarget) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state, workspaceRole, viewerDecision.isExternalSharedTarget]);

  // Hydrate or initialize Firestore workspace when authenticated & email-verified
  useEffect(() => {
    const isTargetingShared = Boolean(requestedSharedWorkspaceId && !forceOwnWorkspace);

    if (!authReady) return;
    if (!gmailUser || !gmailUser.emailVerified) {
      hydratedUidRef.current = null;
      hydratedKeyRef.current = null;
      lastSyncedStateRef.current = null;
      setCheckedSharedLookup(false);
      setAuthorizedSharedWorkspaceId(null);
      setViewerAccessError(null);
      setWorkspaceRole(isTargetingShared ? 'viewer' : 'admin');
      setActiveWorkspaceId(isTargetingShared ? requestedSharedWorkspaceId : null);
      return;
    }

    const userId = gmailUser.uid;
    const hydrationKey = `${userId}:${requestedSharedWorkspaceId || 'none'}:${
      forceOwnWorkspace ? 'own' : 'auto'
    }`;
    if (hydratedKeyRef.current === hydrationKey) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const isBootstrappedAdmin =
          (gmailUser.email || '').trim().toLowerCase() === 'theibraheemagbaje@gmail.com';

        // Case 1: Explicit ?workspace=<ownerUid> opened by someone other than the workspace owner
        if (isTargetingShared && requestedSharedWorkspaceId && userId !== requestedSharedWorkspaceId) {
          setCheckedSharedLookup(false);
          setAuthorizedSharedWorkspaceId(null);
          setViewerAccessError(null);
          setWorkspaceRole('viewer');
          setActiveWorkspaceId(requestedSharedWorkspaceId);

          const matchedId = await findSharedWorkspaceForViewer(
            gmailUser,
            requestedSharedWorkspaceId
          );
          if (cancelled) return;

          setCheckedSharedLookup(true);

          if (matchedId === requestedSharedWorkspaceId) {
            const viewerState = await loadWorkspaceFromFirestore(matchedId, { viewerOnly: true });
            if (cancelled) return;
            if (viewerState) {
              hydratedUidRef.current = userId;
              hydratedKeyRef.current = hydrationKey;
              isHydratingCloudRef.current = true;
              lastSyncedStateRef.current = null;
              setAuthorizedSharedWorkspaceId(matchedId);
              setWorkspaceRole('viewer');
              setActiveWorkspaceId(matchedId);
              setViewerAccessError(null);
              setSelectedTenantIdForDrawer(null);
              setOpenRecordPaymentModal(false);
              setEditingPaymentId(null);
              setComposerOpen(false);
              setCalendarSyncOpen(false);
              setState(viewerState);
              return;
            }
          }

          hydratedUidRef.current = userId;
          hydratedKeyRef.current = hydrationKey;
          lastSyncedStateRef.current = null;
          setAuthorizedSharedWorkspaceId(null);
          setWorkspaceRole('viewer');
          setActiveWorkspaceId(requestedSharedWorkspaceId);
          setViewerAccessError(
            `${gmailUser.email || 'This Google account'} is not authorized as a read-only viewer for this workspace.`
          );
          return;
        }

        // Case 2: No explicit external target — check if non-admin user is already listed as a viewer
        const sharedWorkspaceId =
          !forceOwnWorkspace && !isBootstrappedAdmin && !requestedSharedWorkspaceId
            ? await findSharedWorkspaceForViewer(gmailUser, null)
            : null;
        if (cancelled) return;

        if (sharedWorkspaceId) {
          const viewerState = await loadWorkspaceFromFirestore(sharedWorkspaceId, { viewerOnly: true });
          if (cancelled) return;
          if (viewerState) {
            hydratedUidRef.current = userId;
            hydratedKeyRef.current = hydrationKey;
            isHydratingCloudRef.current = true;
            lastSyncedStateRef.current = null;
            setCheckedSharedLookup(true);
            setAuthorizedSharedWorkspaceId(sharedWorkspaceId);
            setWorkspaceRole('viewer');
            setActiveWorkspaceId(sharedWorkspaceId);
            setViewerAccessError(null);
            setSelectedTenantIdForDrawer(null);
            setOpenRecordPaymentModal(false);
            setEditingPaymentId(null);
            setComposerOpen(false);
            setCalendarSyncOpen(false);
            setState(viewerState);
            return;
          }
        }

        // Case 3: Owner / Admin workspace (own workspace or owner opening their own share link)
        setCheckedSharedLookup(true);
        setAuthorizedSharedWorkspaceId(null);
        setViewerAccessError(null);

        const { isNewWorkspace } = await ensureUserAndWorkspace(gmailUser, stateRef.current);
        if (cancelled) return;
        setWorkspaceRole('admin');
        setActiveWorkspaceId(userId);
        if (isNewWorkspace) {
          await seedWorkspaceSubcollections(userId, stateRef.current);
          if (cancelled) return;
          hydratedUidRef.current = userId;
          hydratedKeyRef.current = hydrationKey;
          lastSyncedStateRef.current = stateRef.current;
          lastCommittedCloudStateRef.current = stateRef.current;
          setCloudSyncError(null);
        } else {
          const cloudState = await loadWorkspaceFromFirestore(userId);
          if (cancelled) return;
          hydratedUidRef.current = userId;
          hydratedKeyRef.current = hydrationKey;
          if (cloudState) {
            isHydratingCloudRef.current = true;
            lastSyncedStateRef.current = cloudState;
            lastCommittedCloudStateRef.current = cloudState;
            setCloudSyncError(null);
            setState(cloudState);
            void ensureViewerProjectionSynced(userId, cloudState).catch((err) => {
              if (!cancelled) {
                setCloudSyncError(formatCloudSyncError(err));
              }
            });
          } else {
            lastSyncedStateRef.current = stateRef.current;
            lastCommittedCloudStateRef.current = stateRef.current;
            setCloudSyncError(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setCloudSyncError(formatCloudSyncError(err));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, gmailUser, requestedSharedWorkspaceId, forceOwnWorkspace, hydrationRetryTick]);

  // Incremental delta sync to Firestore on local mutations (strictly admin only)
  useEffect(() => {
    if (workspaceRole === 'viewer') return;
    if (isHydratingCloudRef.current) {
      isHydratingCloudRef.current = false;
      return;
    }
    if (
      !authReady ||
      !gmailUser ||
      !gmailUser.emailVerified ||
      hydratedUidRef.current !== gmailUser.uid ||
      !lastSyncedStateRef.current
    ) {
      return;
    }

    const prevSynced = lastSyncedStateRef.current;
    if (prevSynced === state) return;
    lastSyncedStateRef.current = state;
    const targetUid = gmailUser.uid;
    const baselineState = lastCommittedCloudStateRef.current ?? prevSynced;

    syncChainRef.current = syncChainRef.current
      .then(() => syncWorkspaceDeltaToFirestore(targetUid, baselineState, state))
      .then(() => {
        lastCommittedCloudStateRef.current = state;
        setCloudSyncError(null);
      })
      .catch((err) => {
        setCloudSyncError(formatCloudSyncError(err));
      });
  }, [state, authReady, gmailUser, workspaceRole]);

  const retryCloudSync = useCallback(async () => {
    if (!authReady || !gmailUser || !gmailUser.emailVerified) {
      setCloudSyncError(null);
      return;
    }
    setIsRetryingCloudSync(true);
    try {
      if (hydratedUidRef.current !== gmailUser.uid || !lastCommittedCloudStateRef.current) {
        hydratedKeyRef.current = null;
        setCloudSyncError(null);
        setHydrationRetryTick((n) => n + 1);
        return;
      }
      const targetUid = gmailUser.uid;
      const committedBaseline = lastCommittedCloudStateRef.current;
      const latestState = stateRef.current;
      await syncChainRef.current;
      await syncWorkspaceDeltaToFirestore(targetUid, committedBaseline, latestState);
      lastCommittedCloudStateRef.current = latestState;
      lastSyncedStateRef.current = latestState;
      setCloudSyncError(null);
    } catch (err) {
      setCloudSyncError(formatCloudSyncError(err));
    } finally {
      setIsRetryingCloudSync(false);
    }
  }, [authReady, gmailUser]);

  // Periodic tick to evaluate scheduled Email/SMS queue
  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const nowIso = `${state.referenceDate}T12:58:00Z`;

  const computedObligations = useMemo(() => {
    return state.obligations.map((ob) =>
      computeObligation(ob, state.payments, state.referenceDate, state.settings.gracePeriodDays)
    );
  }, [state.obligations, state.payments, state.referenceDate, state.settings.gracePeriodDays]);

  const effectiveReceipts = useMemo(() => {
    return state.receiptRequests.map((req) => ({
      ...req,
      status: computeEffectiveReceiptStatus(req, nowIso),
    }));
  }, [state.receiptRequests, nowIso]);

  const evaluatedCommitments = useMemo<EvaluatedCommitment[]>(() => {
    return state.commitments.map((c) => {
      const res = evaluateCommitmentStatus(c, state.payments, state.referenceDate);
      return {
        commitment: c,
        effectiveStatus: res.status,
        amountPaidTowardsObligations: res.amountPaidTowardsObligations,
      };
    });
  }, [state.commitments, state.payments, state.referenceDate]);

  const tenantBehaviours = useMemo(() => {
    const map: Record<string, BehaviourIndicator> = {};
    for (const t of state.tenants) {
      map[t.id] = computeTenantBehaviour(t, computedObligations, state.settings);
    }
    return map;
  }, [state.tenants, computedObligations, state.settings]);

  const summaryMetrics = useMemo<SummaryMetrics>(() => {
    let expectedRent = 0;
    let rentCollected = 0;
    let outstandingRent = 0;
    let totalChargesExpected = 0;
    let totalChargesCollected = 0;
    let totalOutstanding = 0;
    const overdueTenants = new Set<string>();

    for (const co of computedObligations) {
      totalChargesExpected += co.obligation.originalAmount;
      totalChargesCollected += co.amountAllocated;
      totalOutstanding += co.amountOutstanding;
      if (co.obligation.chargeType === 'Rent') {
        expectedRent += co.obligation.originalAmount;
        rentCollected += co.amountAllocated;
        outstandingRent += co.amountOutstanding;
      }
      if (co.dueDatePosition === 'Overdue' && co.amountOutstanding > 0) {
        overdueTenants.add(co.obligation.tenantId);
      }
    }

    const pendingReceiptCount = effectiveReceipts.filter(
      (r) => r.status !== 'Issued' && r.status !== 'Cancelled'
    ).length;
    const overdueReceiptCount = effectiveReceipts.filter((r) => r.status === 'Overdue').length;

    const openCommitmentCount = evaluatedCommitments.filter(
      (c) => c.effectiveStatus === 'Open' || c.effectiveStatus === 'Partially Fulfilled'
    ).length;
    const breachedCommitmentCount = evaluatedCommitments.filter(
      (c) => c.effectiveStatus === 'Breached'
    ).length;

    const commissionAccrued = state.commissions.reduce((acc, c) => acc + c.accruedAmount, 0);
    const commissionPaid = state.commissionPayouts.reduce((acc, p) => acc + p.amount, 0);
    const commissionOutstanding = Math.max(0, commissionAccrued - commissionPaid);
    const expenseBreakdown = computeExpenseBreakdown(state.expenses);

    return {
      expectedRent,
      rentCollected,
      outstandingRent,
      totalChargesExpected,
      totalChargesCollected,
      totalOutstanding,
      overdueTenantCount: overdueTenants.size,
      pendingReceiptCount,
      overdueReceiptCount,
      openCommitmentCount,
      breachedCommitmentCount,
      commissionAccrued,
      commissionPaid,
      commissionOutstanding,
      propertyOperatingExpenses: expenseBreakdown.propertyOperatingTotal,
      propertyOperatingExpenseCount: expenseBreakdown.propertyOperatingCount,
      nonPropertyOutgoings: expenseBreakdown.nonPropertyOutgoingTotal,
      nonPropertyOutgoingCount: expenseBreakdown.nonPropertyOutgoingCount,
      totalExpenses: expenseBreakdown.combinedTotal,
    };
  }, [computedObligations, effectiveReceipts, evaluatedCommitments, state.commissions, state.commissionPayouts, state.expenses]);

  const ageingSummary = useMemo<AgeingBucketSummary[]>(() => {
    const order: AgeingBucket[] = [
      'Not Yet Due',
      '1–7 days',
      '8–30 days',
      '31–60 days',
      '61–90 days',
      '> 90 days',
    ];
    const buckets: Record<AgeingBucket, { count: number; amount: number }> = {
      'Not Yet Due': { count: 0, amount: 0 },
      '1–7 days': { count: 0, amount: 0 },
      '8–30 days': { count: 0, amount: 0 },
      '31–60 days': { count: 0, amount: 0 },
      '61–90 days': { count: 0, amount: 0 },
      '> 90 days': { count: 0, amount: 0 },
    };

    for (const co of computedObligations) {
      if (co.amountOutstanding <= 0) continue;
      buckets[co.ageingBucket].count += 1;
      buckets[co.ageingBucket].amount += co.amountOutstanding;
    }

    return order.map((bucket) => ({
      bucket,
      count: buckets[bucket].count,
      amount: buckets[bucket].amount,
    }));
  }, [computedObligations]);

  const viewerSummary = useMemo(
    () => buildViewerPortfolioSummary(state, computedObligations, effectiveReceipts),
    [state, computedObligations, effectiveReceipts]
  );

  const createUnit: RentalContextValue['createUnit'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const codeTrimmed = input.code.trim();
    if (!codeTrimmed || !input.name.trim()) {
      return { ok: false, error: 'Unit code and name are required.' };
    }
    if (state.units.some((u) => u.code.toLowerCase() === codeTrimmed.toLowerCase())) {
      return { ok: false, error: `Unit code "${codeTrimmed}" already exists.` };
    }
    const cleanApartmentType = input.apartmentType?.trim() || undefined;
    const cleanFeatures = normalizeFeaturesList(input.features);
    const syncedType = input.apartmentCategory
      ? syncLegacyUnitType(input.type, input.apartmentCategory, cleanApartmentType)
      : input.type;
    const newUnit: Unit = {
      id: uid('u'),
      code: codeTrimmed,
      name: input.name.trim(),
      type: syncedType,
      ...(input.apartmentCategory ? { apartmentCategory: input.apartmentCategory } : {}),
      ...(cleanApartmentType ? { apartmentType: cleanApartmentType } : {}),
      ...(cleanFeatures.length > 0 ? { features: cleanFeatures } : {}),
      floorOrWing: input.floorOrWing.trim() || 'Ground Floor',
      occupancyStatus: input.occupancyStatus,
      notes: input.notes?.trim(),
    };
    setState((prev) => ({
      ...prev,
      units: [...prev.units, newUnit],
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Unit',
          newUnit.id,
          'Unit Created',
          `Created unit ${newUnit.code} (${newUnit.name} · ${newUnit.type}).`,
          { newValue: `${newUnit.code} · ${newUnit.occupancyStatus}` }
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true };
  };

  const updateUnitStatus: RentalContextValue['updateUnitStatus'] = (unitId, status, notes) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.units.find((u) => u.id === unitId);
      if (!target) return prev;
      return {
        ...prev,
        units: prev.units.map((u) =>
          u.id === unitId ? { ...u, occupancyStatus: status, notes: notes ?? u.notes } : u
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Unit',
            unitId,
            'Unit Status Updated',
            `Updated ${target.code} occupancy to ${status}.`,
            { previousValue: target.occupancyStatus, newValue: status }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const createTenant: RentalContextValue['createTenant'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const first = input.firstName.trim();
    const last = input.lastName.trim();
    const alias = input.alias?.trim() || '';
    if (!first && !last && !alias) {
      return { ok: false, error: 'Enter at least a name or an alias for this tenant.' };
    }
    const newTenant: Tenant = {
      id: uid('t'),
      firstName: first,
      lastName: last,
      alias: alias || undefined,
      phone: input.phone.trim(),
      email: input.email.trim(),
      archived: false,
      notificationsPaused: false,
      historicalLateCycles: 0,
      createdAt: new Date().toISOString(),
      notes: input.notes?.trim(),
    };
    const contactSummary =
      [newTenant.phone, newTenant.email].filter(Boolean).join(' · ') || 'No contact on file';
    setState((prev) => ({
      ...prev,
      tenants: [...prev.tenants, newTenant],
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Tenant',
          newTenant.id,
          'Tenant Created',
          `Created tenant record for ${formatTenantName(newTenant)}.`,
          { newValue: contactSummary }
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, tenantId: newTenant.id };
  };

  const updateTenant: RentalContextValue['updateTenant'] = (tenantId, patch) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.tenants.find((t) => t.id === tenantId);
      if (!target) return prev;
      return {
        ...prev,
        tenants: prev.tenants.map((t) => (t.id === tenantId ? { ...t, ...patch } : t)),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Tenant',
            tenantId,
            patch.archived ? 'Tenant Archived' : 'Tenant Updated',
            `Updated details for ${formatTenantName(target)}.`,
            { previousValue: `${target.phone}`, newValue: `${patch.phone ?? target.phone}` }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const updateUnitDetailsAndOccupant: RentalContextValue['updateUnitDetailsAndOccupant'] = (
    unitId,
    payload
  ) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyUnitEditAndOccupant(stateRef.current, unitId, payload, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not update unit details.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const deleteUnit: RentalContextValue['deleteUnit'] = (unitId) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyUnitDelete(stateRef.current, unitId, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not delete unit.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const updateTenantDetailsAndOccupancy: RentalContextValue['updateTenantDetailsAndOccupancy'] = (
    tenantId,
    payload
  ) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyTenantEdit(stateRef.current, tenantId, payload, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not update tenant details.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const deleteTenant: RentalContextValue['deleteTenant'] = (tenantId) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyTenantDelete(stateRef.current, tenantId, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not delete tenant.' };
    }
    setState(res.state);
    if (selectedTenantIdForDrawer === tenantId) {
      setSelectedTenantIdForDrawer(null);
    }
    return { ok: true };
  };

  const toggleTenantNotificationPause: RentalContextValue['toggleTenantNotificationPause'] = (
    tenantId,
    paused,
    reason
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.tenants.find((t) => t.id === tenantId);
      if (!target) return prev;
      return {
        ...prev,
        tenants: prev.tenants.map((t) =>
          t.id === tenantId ? { ...t, notificationsPaused: paused, pauseReason: reason } : t
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Tenant',
            tenantId,
            paused ? 'Notifications Paused' : 'Notifications Resumed',
            `${paused ? 'Paused' : 'Resumed'} external reminders for ${formatTenantName(target)}.`,
            {
              previousValue: String(target.notificationsPaused),
              newValue: String(paused),
              reason,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const overrideTenantBehaviour: RentalContextValue['overrideTenantBehaviour'] = (
    tenantId,
    indicator,
    reason
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.tenants.find((t) => t.id === tenantId);
      if (!target) return prev;
      return {
        ...prev,
        tenants: prev.tenants.map((t) =>
          t.id === tenantId
            ? { ...t, behaviourOverride: indicator, behaviourOverrideReason: reason }
            : t
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Tenant',
            tenantId,
            'Behaviour Indicator Overridden',
            `Updated payment behaviour indicator for ${formatTenantName(target)} to ${indicator ?? 'Auto-calculated'}.`,
            {
              previousValue: target.behaviourOverride ?? 'Auto',
              newValue: indicator ?? 'Auto',
              reason,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const createAgreement: RentalContextValue['createAgreement'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    if (input.agreedRent <= 0) {
      return { ok: false, error: 'Agreed rent must be greater than ₦0.' };
    }
    const overlap = hasOverlappingActiveAgreement(input.unitId, state.agreements);
    if (overlap && !input.exceptionNote?.trim()) {
      return {
        ok: false,
        error:
          'This unit already has an Active agreement. Provide an approved exception note or renew the existing agreement instead.',
      };
    }

    const agId = uid('ag');
    const newAgreement: Agreement = {
      id: agId,
      tenantId: input.tenantId,
      unitId: input.unitId,
      status: 'Active',
      rentCycle: input.rentCycle,
      agreedRent: input.agreedRent,
      securityLevy: input.securityLevy,
      startDate: input.startDate,
      endDate: input.endDate,
      dueDate: input.dueDate,
      exceptionNote: input.exceptionNote?.trim(),
      createdAt: new Date().toISOString(),
    };

    const rentObligation: RentalObligation = {
      id: uid('ob'),
      agreementId: agId,
      tenantId: input.tenantId,
      unitId: input.unitId,
      chargeType: 'Rent',
      rentalPeriodLabel: input.rentalPeriodLabel.trim() || `${input.startDate.slice(0, 4)} Rent`,
      originalAmount: input.agreedRent,
      dueDate: input.dueDate,
      underReview: false,
      createdAt: new Date().toISOString(),
    };

    const newObligations: RentalObligation[] = [rentObligation];
    if (input.securityLevy > 0) {
      newObligations.push({
        id: uid('ob'),
        agreementId: agId,
        tenantId: input.tenantId,
        unitId: input.unitId,
        chargeType: 'Security Levy',
        rentalPeriodLabel: `${input.rentalPeriodLabel.trim() || input.startDate.slice(0, 4)} Security Levy`,
        originalAmount: input.securityLevy,
        dueDate: input.dueDate,
        underReview: false,
        createdAt: new Date().toISOString(),
      });
    }

    setState((prev) => {
      const tenant = prev.tenants.find((t) => t.id === input.tenantId);
      const unit = prev.units.find((u) => u.id === input.unitId);
      return {
        ...prev,
        units: prev.units.map((u) =>
          u.id === input.unitId ? { ...u, occupancyStatus: 'Occupied' } : u
        ),
        agreements: [...prev.agreements, newAgreement],
        obligations: [...prev.obligations, ...newObligations],
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Agreement',
            agId,
            'Agreement Created',
            `Created active ${input.rentCycle} agreement for ${formatTenantName(tenant)} on ${unit?.code} (₦${input.agreedRent.toLocaleString()}).`,
            {
              newValue: `Rent ₦${input.agreedRent.toLocaleString()} · Due ${input.dueDate}`,
              reason: input.exceptionNote,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
    return { ok: true };
  };

  const renewAgreement: RentalContextValue['renewAgreement'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const oldAg = state.agreements.find((a) => a.id === input.previousAgreementId);
    if (!oldAg) return { ok: false, error: 'Previous agreement not found.' };
    if (input.agreedRent <= 0) return { ok: false, error: 'Agreed rent must be positive.' };

    const newAgId = uid('ag');
    const newAgreement: Agreement = {
      id: newAgId,
      tenantId: oldAg.tenantId,
      unitId: oldAg.unitId,
      status: 'Active',
      rentCycle: input.rentCycle,
      agreedRent: input.agreedRent,
      securityLevy: input.securityLevy,
      startDate: input.startDate,
      endDate: input.endDate,
      dueDate: input.dueDate,
      previousAgreementId: oldAg.id,
      createdAt: new Date().toISOString(),
    };

    const newObligations: RentalObligation[] = [
      {
        id: uid('ob'),
        agreementId: newAgId,
        tenantId: oldAg.tenantId,
        unitId: oldAg.unitId,
        chargeType: 'Rent',
        rentalPeriodLabel: input.rentalPeriodLabel.trim() || `${input.startDate.slice(0, 4)} Renewal Rent`,
        originalAmount: input.agreedRent,
        dueDate: input.dueDate,
        underReview: false,
        createdAt: new Date().toISOString(),
      },
    ];
    if (input.securityLevy > 0) {
      newObligations.push({
        id: uid('ob'),
        agreementId: newAgId,
        tenantId: oldAg.tenantId,
        unitId: oldAg.unitId,
        chargeType: 'Security Levy',
        rentalPeriodLabel: `${input.rentalPeriodLabel.trim() || input.startDate.slice(0, 4)} Security Levy`,
        originalAmount: input.securityLevy,
        dueDate: input.dueDate,
        underReview: false,
        createdAt: new Date().toISOString(),
      });
    }

    setState((prev) => {
      const tenant = prev.tenants.find((t) => t.id === oldAg.tenantId);
      const unit = prev.units.find((u) => u.id === oldAg.unitId);
      return {
        ...prev,
        agreements: [
          ...prev.agreements.map((a) =>
            a.id === oldAg.id
              ? { ...a, status: 'Renewed / Superseded' as const, supersededById: newAgId }
              : a
          ),
          newAgreement,
        ],
        obligations: [...prev.obligations, ...newObligations],
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Agreement',
            newAgId,
            'Agreement Renewed',
            `Renewed tenancy for ${formatTenantName(tenant)} (${unit?.code}). Historical terms preserved on ${oldAg.id}.`,
            {
              previousValue: `₦${oldAg.agreedRent.toLocaleString()} (${oldAg.startDate} to ${oldAg.endDate})`,
              newValue: `₦${input.agreedRent.toLocaleString()} (${input.startDate} to ${input.endDate})`,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
    return { ok: true };
  };

  const toggleObligationReview: RentalContextValue['toggleObligationReview'] = (
    obligationId,
    underReview,
    reason
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const ob = prev.obligations.find((o) => o.id === obligationId);
      if (!ob) return prev;
      return {
        ...prev,
        obligations: prev.obligations.map((o) =>
          o.id === obligationId ? { ...o, underReview, reviewReason: reason } : o
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Obligation',
            obligationId,
            underReview ? 'Marked Under Review' : 'Cleared Review Hold',
            `${underReview ? 'Placed' : 'Removed'} review flag on ${ob.rentalPeriodLabel}.`,
            {
              previousValue: ob.underReview ? 'Under Review' : 'Active',
              newValue: underReview ? 'Under Review' : 'Active',
              reason,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const recordPayment: RentalContextValue['recordPayment'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { ok: false, error: 'Payment amount must be greater than ₦0.' };
    }
    const timeCheck = normalizeTimeReceived(input.timeReceived);
    if (!timeCheck.ok) {
      return { ok: false, error: timeCheck.error };
    }

    const current = stateRef.current;
    const agreement = current.agreements.find((a) => a.id === input.agreementId);
    const tenant = current.tenants.find((t) => t.id === input.tenantId);
    if (!agreement || !tenant) {
      return { ok: false, error: 'Select a valid tenant and tenancy agreement.' };
    }

    let baseObligations = current.obligations;
    let cleanAllocations = input.allocations
      .filter((a) => Number.isFinite(a.amount) && a.amount > 0)
      .map((a) => ({
        obligationId: a.obligationId,
        amount: Math.round(a.amount * 100) / 100,
      }));

    let inlineCreatedSummary: string | undefined;
    if (input.inlineObligation) {
      const inline = input.inlineObligation;
      const labelTrim = inline.rentalPeriodLabel.trim();
      if (!labelTrim) {
        return { ok: false, error: 'Enter a label for the obligation being recorded.' };
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(inline.dueDate.trim())) {
        return { ok: false, error: 'Valid due date (YYYY-MM-DD) is required for the obligation.' };
      }
      const normalizedChargeAmount = Math.max(
        0,
        Math.round((Number(inline.originalAmount) || 0) * 100) / 100
      );
      if (normalizedChargeAmount <= 0) {
        return { ok: false, error: 'Expected obligation amount must be greater than ₦0.' };
      }

      const existingMatch = baseObligations.find((o) => {
        if (o.agreementId !== agreement.id || o.chargeType !== inline.chargeType) return false;
        if (o.rentalPeriodLabel.trim().toLowerCase() === labelTrim.toLowerCase()) return true;
        if (inline.chargeType === 'Other Charge') {
          const sameCategory =
            (inline.categoryId && o.categoryId === inline.categoryId) ||
            (inline.categoryLabel &&
              o.categoryLabel?.trim().toLowerCase() === inline.categoryLabel.trim().toLowerCase());
          if (!sameCategory) return false;
        }
        return Boolean(inline.cycleYear && doesObligationMatchCycle(o, inline.cycleYear));
      });

      let targetOb: RentalObligation;
      if (existingMatch) {
        targetOb = existingMatch;
      } else {
        targetOb = {
          id: uid('ob'),
          agreementId: agreement.id,
          tenantId: tenant.id,
          unitId: agreement.unitId,
          chargeType: inline.chargeType,
          ...(inline.categoryId?.trim() ? { categoryId: inline.categoryId.trim() } : {}),
          ...(inline.categoryLabel?.trim() ? { categoryLabel: inline.categoryLabel.trim() } : {}),
          ...(inline.chargeType === 'Other Charge'
            ? { commissionEligible: Boolean(inline.commissionEligible) }
            : {}),
          rentalPeriodLabel: labelTrim,
          originalAmount: normalizedChargeAmount,
          dueDate: inline.dueDate.trim(),
          underReview: false,
          createdAt: new Date().toISOString(),
        };
        baseObligations = [...baseObligations, targetOb];
        inlineCreatedSummary = `${targetOb.rentalPeriodLabel} (₦${targetOb.originalAmount.toLocaleString()})`;
      }

      const alreadyPaidOnTarget = computeObligation(
        targetOb,
        current.payments,
        current.referenceDate,
        current.settings.gracePeriodDays
      ).amountAllocated;
      const availableCapacity = Math.max(
        0,
        Math.round((targetOb.originalAmount - alreadyPaidOnTarget) * 100) / 100
      );
      const allocAmt = Math.min(input.amount, availableCapacity);
      cleanAllocations =
        allocAmt > 0
          ? [{ obligationId: targetOb.id, amount: Math.round(allocAmt * 100) / 100 }]
          : [];
    }

    const allocatedTotal = cleanAllocations.reduce((s, a) => s + a.amount, 0);
    if (allocatedTotal > input.amount + 0.01) {
      return { ok: false, error: 'Allocated total cannot exceed payment amount.' };
    }

    const isDuplicate = checkDuplicateBankReference(input.bankReference, current.payments);
    const payId = uid('pay');
    let seqNum = current.payments.length + 45;
    const existingRefs = new Set(current.payments.map((p) => p.systemRef));
    while (existingRefs.has(`PAY-2026-${String(seqNum).padStart(4, '0')}`)) {
      seqNum += 1;
    }
    const sysRef = `PAY-2026-${String(seqNum).padStart(4, '0')}`;
    const unappliedAmount = Math.max(0, Math.round((input.amount - allocatedTotal) * 100) / 100);
    const resolvedRentYear =
      input.rentYearCovered?.trim() ||
      deriveRentYearLabel(cleanAllocations, baseObligations, input.dateReceived);

    const newPayment: Payment = {
      id: payId,
      systemRef: sysRef,
      tenantId: input.tenantId,
      agreementId: input.agreementId,
      unitId: agreement.unitId,
      amount: Math.round(input.amount * 100) / 100,
      dateReceived: input.dateReceived,
      ...(timeCheck.value ? { timeReceived: timeCheck.value } : {}),
      dateRecorded: new Date().toISOString(),
      method: input.method,
      bankReference: input.bankReference.trim(),
      status: 'Confirmed',
      allocations: cleanAllocations,
      unappliedAmount,
      rentYearCovered: resolvedRentYear,
      notes: input.notes.trim(),
      recordedBy: current.property.managerName,
      duplicateFlag: isDuplicate,
    };

    const primaryIssuer =
      current.contacts.find((c) => c.role === 'Receipt Issuer' && c.isPrimaryReceiptIssuer) ||
      current.contacts.find((c) => c.role === 'Receipt Issuer');

    const unit = current.units.find((u) => u.id === agreement.unitId);
    const allocatedObligations = baseObligations.filter((o) =>
      newPayment.allocations.some((a) => a.obligationId === o.id)
    );
    const periodCovered =
      allocatedObligations.map((o) => o.rentalPeriodLabel).join(', ') ||
      (resolvedRentYear ? `${resolvedRentYear} Unapplied Credit` : 'Unapplied Credit');
    const securityLevyIncluded = newPayment.allocations.reduce((sum, a) => {
      const ob = baseObligations.find((o) => o.id === a.obligationId);
      return ob?.chargeType === 'Security Levy' ? sum + a.amount : sum;
    }, 0);

    const updatedPayments = [newPayment, ...current.payments];
    const remainingForAgreement = baseObligations
      .filter((o) => o.agreementId === agreement.id)
      .reduce(
        (sum, o) =>
          sum +
          computeObligation(o, updatedPayments, current.referenceDate, current.settings.gracePeriodDays)
            .amountOutstanding,
        0
      );

    const slaDate = new Date(
      new Date().getTime() + current.settings.receiptSlaHours * 60 * 60 * 1000
    ).toISOString();

    const rcpId = uid('rcp-req');
    const newReceipt: ReceiptRequest = {
      id: rcpId,
      paymentId: payId,
      paymentRef: sysRef,
      tenantId: tenant.id,
      unitId: agreement.unitId,
      amount: newPayment.amount,
      datePaid: input.dateReceived,
      rentalPeriodCovered: periodCovered,
      securityLevyIncluded,
      remainingBalanceAtPayment: remainingForAgreement,
      issuerContactId: primaryIssuer?.id || 'c-issuer-1',
      status: primaryIssuer && !current.settings.globalNotificationsPaused ? 'Notified' : 'Created',
      createdAt: new Date().toISOString(),
      slaDeadlineAt: slaDate,
    };

    const paidDateTimeLabel = timeCheck.value
      ? `${input.dateReceived} at ${timeCheck.value}`
      : input.dateReceived;

    // Notifications to Receipt Issuer (Email + SMS tracked independently)
    const newNotifications: NotificationRecord[] = [];
    const emailProviderLabel =
      current.settings.preferredEmailProvider === 'smtp'
        ? 'SMTP'
        : current.settings.preferredEmailProvider === 'gmail'
        ? 'Gmail'
        : 'Ledger Only';

    if (primaryIssuer && !current.settings.globalNotificationsPaused) {
      const evtId = uid('evt-rcp');
      if (primaryIssuer.emailEnabled && primaryIssuer.email?.trim()) {
        newNotifications.push({
          id: uid('ntf'),
          eventId: evtId,
          eventType: 'Payment Recorded / Receipt Request',
          relatedRecordId: rcpId,
          tenantId: tenant.id,
          recipientName: primaryIssuer.name,
          recipientRole: 'Receipt Issuer',
          recipientContact: primaryIssuer.email.trim(),
          channel: 'Email',
          status: input.simulateNotificationFailure
            ? 'Failed'
            : current.settings.autoSendPaymentReceipts && emailProviderLabel !== 'Ledger Only'
            ? 'Queued'
            : 'Delivered',
          deliveryProvider: emailProviderLabel,
          subject: `Receipt Request: ${sysRef} — ${formatTenantName(tenant)} (${unit?.code})`,
          messageBody: `Dear ${primaryIssuer.name.split(' ')[0]},\n\nConfirmed payment ${sysRef} of ₦${newPayment.amount.toLocaleString()} was received on ${paidDateTimeLabel} from ${formatTenantName(tenant)} (${unit?.name} · ${unit?.type}) covering ${periodCovered} (Rent Year: ${resolvedRentYear}). Security levy included: ₦${securityLevyIncluded.toLocaleString()}. Remaining balance: ₦${remainingForAgreement.toLocaleString()}.\n\nPlease issue the official receipt within ${current.settings.receiptSlaHours} hours.\n\nRegards,\n${current.property.name}`,
          scheduledAt: new Date().toISOString(),
          attemptedAt: input.simulateNotificationFailure ? new Date().toISOString() : undefined,
          retryCount: 0,
          failureReason: input.simulateNotificationFailure
            ? 'Simulated SMTP relay timeout — payment saved safely'
            : undefined,
        });
      }
      if (primaryIssuer.smsEnabled && primaryIssuer.phone?.trim()) {
        newNotifications.push({
          id: uid('ntf'),
          eventId: evtId,
          eventType: 'Payment Recorded / Receipt Request',
          relatedRecordId: rcpId,
          tenantId: tenant.id,
          recipientName: primaryIssuer.name,
          recipientRole: 'Receipt Issuer',
          recipientContact: primaryIssuer.phone.trim(),
          channel: 'SMS',
          status: input.simulateNotificationFailure ? 'Retry Pending' : 'Sent',
          deliveryProvider: 'Ledger Only',
          messageBody: `Receipt Request ${sysRef}: ${formatTenantName(tenant)} (${unit?.code}) paid ₦${newPayment.amount.toLocaleString()} on ${paidDateTimeLabel} (${resolvedRentYear}). Bal: ₦${remainingForAgreement.toLocaleString()}. Please issue official receipt.`,
          scheduledAt: new Date().toISOString(),
          attemptedAt: new Date().toISOString(),
          retryCount: input.simulateNotificationFailure ? 1 : 0,
          failureReason: input.simulateNotificationFailure
            ? 'SMS carrier transient failure; queued for retry'
            : undefined,
        });
      }
    }

    if (
      current.settings.sendTenantPaymentConfirmation &&
      !current.settings.globalNotificationsPaused &&
      !tenant.notificationsPaused &&
      tenant.email?.trim()
    ) {
      newNotifications.push({
        id: uid('ntf'),
        eventId: uid('evt-pay-conf'),
        eventType: 'Payment Recorded / Receipt Request',
        relatedRecordId: payId,
        tenantId: tenant.id,
        recipientName: formatTenantName(tenant),
        recipientRole: 'Tenant',
        recipientContact: tenant.email.trim(),
        channel: 'Email',
        status: input.simulateNotificationFailure
          ? 'Failed'
          : current.settings.autoSendPaymentReceipts && emailProviderLabel !== 'Ledger Only'
          ? 'Queued'
          : 'Delivered',
        deliveryProvider: emailProviderLabel,
        subject: `Payment Confirmation (${sysRef}) — ${current.property.name}`,
        messageBody: `Dear ${tenant.firstName || tenant.alias || 'Tenant'},\n\nThank you. We confirm receipt of your payment of ₦${newPayment.amount.toLocaleString()} (${input.method}) on ${paidDateTimeLabel} for ${unit?.name} (${periodCovered}).\n\nRemaining balance on this tenancy: ₦${remainingForAgreement.toLocaleString()}.\nYour official receipt request (${rcpId}) has been routed for issuance.\n\nWarm regards,\n${current.property.managerName}\n${current.property.name}`,
        scheduledAt: new Date().toISOString(),
        attemptedAt: input.simulateNotificationFailure ? new Date().toISOString() : undefined,
        retryCount: 0,
        failureReason: input.simulateNotificationFailure
          ? 'Simulated relay failure — payment confirmed in ledger'
          : undefined,
      });
    }

    // Commission accrual strictly on eligible Rent / eligible custom category collected
    const { eligibleRent, commissionAmount } = calculateCommissionOnAllocations(
      newPayment.allocations,
      baseObligations,
      current.settings.lawyerCommissionRatePercent
    );
    const newCommissions: CommissionRecord[] = [];
    if (commissionAmount > 0) {
      newCommissions.push({
        id: uid('comm'),
        paymentId: payId,
        agreementId: agreement.id,
        tenantId: tenant.id,
        ratePercent: current.settings.lawyerCommissionRatePercent,
        eligibleRentCollected: eligibleRent,
        accruedAmount: commissionAmount,
        createdAt: new Date().toISOString(),
        note: `${current.settings.lawyerCommissionRatePercent}% on ₦${eligibleRent.toLocaleString()} eligible rent collected (${sysRef})`,
      });
    }

    const touchedIds = new Set(newPayment.allocations.map((a) => a.obligationId));
    const syncedObligations = syncTouchedObligationsSettlement(
      baseObligations,
      touchedIds,
      updatedPayments,
      current.referenceDate,
      current.settings.gracePeriodDays
    );

    const auditEntries: AuditLogEntry[] = [
      makeAudit(
        current.property.managerName,
        'Payment',
        payId,
        'Payment Recorded',
        `Recorded ${sysRef} (₦${newPayment.amount.toLocaleString()}) on ${paidDateTimeLabel} for ${formatTenantName(tenant)} (${unit?.code}) covering ${periodCovered} (${resolvedRentYear}). Created receipt request ${rcpId}.`,
        {
          newValue: `₦${newPayment.amount.toLocaleString()} · ${input.method}${input.bankReference ? ` · ${input.bankReference}` : ''} · ${resolvedRentYear}`,
        }
      ),
    ];
    if (inlineCreatedSummary) {
      auditEntries.push(
        makeAudit(
          current.property.managerName,
          'Agreement',
          agreement.id,
          'Cycle Obligation Added',
          `Created ${inlineCreatedSummary} inline while recording ${sysRef} for ${formatTenantName(tenant)} (${unit?.code}).`,
          { newValue: resolvedRentYear }
        )
      );
    }

    const nextState: RentalAppState = {
      ...current,
      payments: updatedPayments,
      obligations: syncedObligations,
      receiptRequests: [newReceipt, ...current.receiptRequests],
      notifications: [...newNotifications, ...current.notifications],
      commissions: [...newCommissions, ...current.commissions],
      auditLogs: [...auditEntries, ...current.auditLogs],
    };

    stateRef.current = nextState;
    setState(nextState);

    return {
      ok: true,
      paymentId: payId,
      systemRef: sysRef,
      createdNotifications: newNotifications,
      duplicateWarning: isDuplicate,
    };
  };

  const editPayment: RentalContextValue['editPayment'] = (paymentId, payload) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyPaymentEdit(stateRef.current, paymentId, payload, uid);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    stateRef.current = res.nextState;
    setState(res.nextState);
    return { ok: true, duplicateWarning: res.duplicateWarning };
  };

  const createCycleObligation: RentalContextValue['createCycleObligation'] = (payload) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyCreateCycleObligation(stateRef.current, payload, uid);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    stateRef.current = res.nextState;
    setState(res.nextState);
    return {
      ok: true,
      createdObligationIds: res.createdObligationIds,
      rentObligationId: res.rentObligationId,
    };
  };

  const reversePayment: RentalContextValue['reversePayment'] = (paymentId, reason) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyPaymentReversal(stateRef.current, paymentId, reason, uid);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    stateRef.current = res.nextState;
    setState(res.nextState);
    return { ok: true };
  };

  const restorePayment: RentalContextValue['restorePayment'] = (paymentId, reason = '') => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyRestoreReversedPayment(stateRef.current, paymentId, reason, uid);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    stateRef.current = res.nextState;
    setState(res.nextState);
    return {
      ok: true,
      duplicateWarning: res.duplicateWarning,
      capacityAdjustedWarning: res.capacityAdjustedWarning,
    };
  };

  const deletePayment: RentalContextValue['deletePayment'] = (paymentId, reason = '') => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyPaymentDelete(stateRef.current, paymentId, reason, uid);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    if (editingPaymentId === paymentId) {
      setEditingPaymentId(null);
    }
    stateRef.current = res.nextState;
    setState(res.nextState);
    return { ok: true };
  };

  const acknowledgeReceipt: RentalContextValue['acknowledgeReceipt'] = (receiptId, note) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const req = prev.receiptRequests.find((r) => r.id === receiptId);
      if (!req) return prev;
      return {
        ...prev,
        receiptRequests: prev.receiptRequests.map((r) =>
          r.id === receiptId
            ? {
                ...r,
                status: 'Acknowledged',
                acknowledgedAt: new Date().toISOString(),
                acknowledgedNote: note.trim() || 'Acknowledged via phone/WhatsApp.',
              }
            : r
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Receipt',
            receiptId,
            'Receipt Request Acknowledged',
            `Recorded issuer acknowledgement for ${req.paymentRef}.`,
            { previousValue: req.status, newValue: 'Acknowledged', reason: note }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const issueReceipt: RentalContextValue['issueReceipt'] = (
    receiptId,
    officialReceiptNumber,
    issuedDate,
    evidenceNote
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const req = prev.receiptRequests.find((r) => r.id === receiptId);
      if (!req) return prev;
      return {
        ...prev,
        receiptRequests: prev.receiptRequests.map((r) =>
          r.id === receiptId
            ? {
                ...r,
                status: 'Issued',
                officialReceiptNumber: officialReceiptNumber.trim(),
                issuedDate,
                evidenceNote: evidenceNote.trim(),
              }
            : r
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Receipt',
            receiptId,
            'Official Receipt Issued',
            `Closed receipt request for ${req.paymentRef} with official receipt #${officialReceiptNumber.trim()}.`,
            {
              previousValue: req.status,
              newValue: `Issued · #${officialReceiptNumber.trim()} (${issuedDate})`,
            }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const cancelReceipt: RentalContextValue['cancelReceipt'] = (receiptId, reason) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const req = prev.receiptRequests.find((r) => r.id === receiptId);
      if (!req) return prev;
      return {
        ...prev,
        receiptRequests: prev.receiptRequests.map((r) =>
          r.id === receiptId ? { ...r, status: 'Cancelled', cancellationReason: reason } : r
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Receipt',
            receiptId,
            'Receipt Request Cancelled',
            `Cancelled receipt request for ${req.paymentRef}.`,
            { previousValue: req.status, newValue: 'Cancelled', reason }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const retryNotification: RentalContextValue['retryNotification'] = (
    notificationId,
    forceSucceed = true
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const n = prev.notifications.find((item) => item.id === notificationId);
      if (!n) return prev;
      const newStatus = forceSucceed ? 'Delivered' : 'Exhausted / Action Required';
      return {
        ...prev,
        notifications: prev.notifications.map((item) =>
          item.id === notificationId
            ? {
                ...item,
                status: newStatus,
                attemptedAt: new Date().toISOString(),
                retryCount: item.retryCount + 1,
                failureReason: forceSucceed ? undefined : 'Max retries reached; manual follow-up required.',
              }
            : item
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Notification',
            notificationId,
            'Notification Retried',
            `Retried ${n.channel} notification to ${n.recipientName} (${n.eventType}) — Result: ${newStatus}.`,
            { previousValue: n.status, newValue: newStatus }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const appendNotifications: RentalContextValue['appendNotifications'] = useCallback(
    (records, auditAction = 'Custom Message Recorded', auditSummary) => {
      if (isReadOnlyRef.current) return;
      if (records.length === 0) return;
      setState((prev) => ({
        ...prev,
        notifications: [...records, ...prev.notifications],
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Notification',
            records[0].eventId,
            auditAction,
            auditSummary ||
              `Logged ${records.length} ${records[0].channel} message(s) (${records[0].eventType}).`
          ),
          ...prev.auditLogs,
        ],
      }));
    },
    []
  );

  const updateNotificationRecord: RentalContextValue['updateNotificationRecord'] = useCallback(
    (notificationId, patch, auditAction, auditSummary) => {
      if (isReadOnlyRef.current) return;
      setState((prev) => {
        const existing = prev.notifications.find((n) => n.id === notificationId);
        if (!existing) return prev;
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === notificationId ? { ...n, ...patch } : n
          ),
          auditLogs: auditAction
            ? [
                makeAudit(
                  prev.property.managerName,
                  'Notification',
                  notificationId,
                  auditAction,
                  auditSummary ||
                    `Updated ${existing.channel} to ${existing.recipientName} (${patch.status || existing.status}).`,
                  {
                    previousValue: existing.status,
                    newValue: patch.status || existing.status,
                    reason: patch.failureReason,
                  }
                ),
                ...prev.auditLogs,
              ]
            : prev.auditLogs,
        };
      });
    },
    []
  );

  const cancelScheduledNotification: RentalContextValue['cancelScheduledNotification'] = useCallback(
    (notificationId, reason) => {
      if (isReadOnlyRef.current) return;
      setState((prev) => {
        const existing = prev.notifications.find((n) => n.id === notificationId);
        if (!existing) return prev;
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === notificationId
              ? {
                  ...n,
                  status: 'Cancelled',
                  cancelledAt: new Date().toISOString(),
                  failureReason: reason || 'Cancelled before dispatch',
                }
              : n
          ),
          auditLogs: [
            makeAudit(
              prev.property.managerName,
              'Notification',
              notificationId,
              'Scheduled Message Cancelled',
              `Cancelled scheduled ${existing.channel} to ${existing.recipientName}.`,
              { previousValue: existing.status, newValue: 'Cancelled', reason }
            ),
            ...prev.auditLogs,
          ],
        };
      });
    },
    []
  );

  const rescheduleNotification: RentalContextValue['rescheduleNotification'] = useCallback(
    (notificationId, scheduledAtIso, overrideQuietHours) => {
      if (isReadOnlyRef.current) return;
      setState((prev) => {
        const existing = prev.notifications.find((n) => n.id === notificationId);
        if (!existing) return prev;
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === notificationId
              ? {
                  ...n,
                  status: 'Queued',
                  scheduledAt: scheduledAtIso,
                  cancelledAt: undefined,
                  failureReason: undefined,
                  overrideQuietHours: overrideQuietHours ?? n.overrideQuietHours,
                }
              : n
          ),
          auditLogs: [
            makeAudit(
              prev.property.managerName,
              'Notification',
              notificationId,
              'Message Rescheduled',
              `Rescheduled ${existing.channel} to ${existing.recipientName} for ${scheduledAtIso}.`,
              { previousValue: existing.scheduledAt, newValue: scheduledAtIso }
            ),
            ...prev.auditLogs,
          ],
        };
      });
    },
    []
  );

  const dueScheduledNotifications = useMemo(() => {
    return state.notifications.filter(
      (n) => n.status === 'Queued' && !n.cancelledAt && isScheduleDue(n.scheduledAt, clockNowMs)
    );
  }, [state.notifications, clockNowMs]);

  const scheduledCount = useMemo(() => {
    return state.notifications.filter((n) => n.status === 'Queued' && !n.cancelledAt).length;
  }, [state.notifications]);

  // Automatic background queue dispatch for Server SMTP & SMS Webhook Gateway when enabled (admin only)
  useEffect(() => {
    if (isReadOnlyViewer) return;
    if (state.settings.globalNotificationsPaused) return;
    if (dueScheduledNotifications.length === 0) return;

    const inQuiet = isWithinQuietHours(
      new Date(clockNowMs).toISOString(),
      state.settings.quietHoursStart,
      state.settings.quietHoursEnd
    );

    for (const item of dueScheduledNotifications) {
      if (!item.recipientContact?.trim()) continue;
      if (dispatchingIdsRef.current.has(item.id)) continue;
      if (inQuiet && !item.overrideQuietHours) continue;

      if (
        item.channel === 'Email' &&
        state.settings.preferredEmailProvider === 'smtp' &&
        integrationStatus?.smtpConfigured &&
        (item.isCustom
          ? state.settings.autoSendCustomScheduled
          : state.settings.autoSendScheduledReminders)
      ) {
        dispatchingIdsRef.current.add(item.id);
        void sendEmailViaSmtp({
          to: item.recipientContact,
          subject: item.subject || `Message from ${state.property.name}`,
          body: item.messageBody,
          replyTo: state.property.managerEmail,
        })
          .then((res) => {
            updateNotificationRecord(
              item.id,
              {
                status: 'Delivered',
                attemptedAt: new Date().toISOString(),
                deliveryProvider: 'SMTP',
                externalMessageId: res.messageId,
                failureReason: undefined,
              },
              'Scheduled Email Auto-Sent',
              `Automatically dispatched scheduled Email via SMTP to ${item.recipientName}.`
            );
          })
          .catch((err) => {
            updateNotificationRecord(
              item.id,
              {
                status: 'Failed',
                attemptedAt: new Date().toISOString(),
                deliveryProvider: 'SMTP',
                failureReason: err instanceof Error ? err.message : 'SMTP delivery failed',
              },
              'Scheduled Email Failed',
              `Scheduled SMTP delivery failed for ${item.recipientName}.`
            );
          })
          .finally(() => {
            dispatchingIdsRef.current.delete(item.id);
          });
      } else if (
        item.channel === 'SMS' &&
        integrationStatus?.smsWebhookConfigured &&
        (item.isCustom
          ? state.settings.autoSendCustomScheduled
          : state.settings.autoSendScheduledReminders)
      ) {
        dispatchingIdsRef.current.add(item.id);
        void sendSmsViaGateway({
          to: item.recipientContact,
          message: item.messageBody,
          reference: item.id,
        })
          .then((res) => {
            const parsedUnits = res.units !== undefined ? Number(res.units) : NaN;
            const effectiveUnits =
              Number.isFinite(parsedUnits) && parsedUnits > 0
                ? parsedUnits
                : getSmsRecordUnits({
                    status: 'Sent',
                    messageBody: item.messageBody,
                  }).billableUnits;
            const costNaira = getSmsRecordCostNaira(
              {
                status: 'Sent',
                messageBody: item.messageBody,
                smsUnits: effectiveUnits,
              },
              state.settings.smsUnitCostNaira
            );
            updateNotificationRecord(
              item.id,
              {
                status: 'Sent',
                attemptedAt: new Date().toISOString(),
                deliveryProvider: res.provider,
                externalMessageId: res.messageId,
                smsUnits: effectiveUnits,
                smsCostNaira: costNaira,
                failureReason: undefined,
              },
              'Scheduled SMS Auto-Sent',
              `Automatically dispatched scheduled SMS via ${res.provider} to ${item.recipientName}.`
            );
          })
          .catch((err) => {
            updateNotificationRecord(
              item.id,
              {
                status: 'Failed',
                attemptedAt: new Date().toISOString(),
                deliveryProvider: 'SMS Gateway',
                failureReason: err instanceof Error ? err.message : 'SMS gateway failed',
              },
              'Scheduled SMS Failed',
              `Scheduled SMS gateway delivery failed for ${item.recipientName}.`
            );
          })
          .finally(() => {
            dispatchingIdsRef.current.delete(item.id);
          });
      }
    }
  }, [
    clockNowMs,
    dueScheduledNotifications,
    integrationStatus?.smtpConfigured,
    integrationStatus?.smsWebhookConfigured,
    state.property.managerEmail,
    state.property.name,
    state.settings.autoSendCustomScheduled,
    state.settings.autoSendScheduledReminders,
    state.settings.globalNotificationsPaused,
    state.settings.preferredEmailProvider,
    state.settings.quietHoursEnd,
    state.settings.quietHoursStart,
    state.settings.smsUnitCostNaira,
    updateNotificationRecord,
    isReadOnlyViewer,
  ]);

  const runScheduledReminders: RentalContextValue['runScheduledReminders'] = () => {
    if (isReadOnlyRef.current) {
      return {
        createdCount: 0,
        message: READ_ONLY_ERROR,
      };
    }
    if (state.settings.globalNotificationsPaused) {
      return {
        createdCount: 0,
        message: 'Global notifications are currently paused. No reminders were dispatched.',
      };
    }

    const newlyCreated: NotificationRecord[] = [];
    const existingKeys = new Set(
      state.notifications.map((n) => `${n.eventId}::${n.recipientContact}::${n.channel}`)
    );

    const isAutoSmtp =
      state.settings.preferredEmailProvider === 'smtp' &&
      Boolean(integrationStatus?.smtpConfigured) &&
      state.settings.autoSendScheduledReminders;
    const isGmailMode = state.settings.preferredEmailProvider === 'gmail';

    for (const co of computedObligations) {
      if (co.amountOutstanding <= 0 || co.obligation.underReview) continue;
      const tenant = state.tenants.find((t) => t.id === co.obligation.tenantId);
      const unit = state.units.find((u) => u.id === co.obligation.unitId);
      if (!tenant || tenant.archived || tenant.notificationsPaused) continue;

      const daysUntilDue = diffDays(state.referenceDate, co.obligation.dueDate);
      let eventType: NotificationRecord['eventType'] | null = null;
      let eventKey = '';

      if (daysUntilDue > 0 && state.settings.preDueOffsetsDays.includes(daysUntilDue)) {
        eventType = 'Pre-Due Reminder';
        eventKey = `pre-${co.obligation.id}-${daysUntilDue}`;
      } else if (daysUntilDue === 0) {
        eventType = 'Due-Date Reminder';
        eventKey = `due-${co.obligation.id}`;
      } else if (co.dueDatePosition === 'Overdue') {
        eventType = 'Overdue Reminder';
        eventKey = `overdue-${co.obligation.id}-${state.referenceDate}`;
      }

      if (eventType) {
        const partialNote =
          co.settlementPosition === 'Partially Paid'
            ? ` (Remaining balance after partial payment: ₦${co.amountOutstanding.toLocaleString()})`
            : '';
        if (tenant.email) {
          const k = `${eventKey}::${tenant.email}::Email`;
          if (!existingKeys.has(k)) {
            existingKeys.add(k);
            newlyCreated.push({
              id: uid('ntf'),
              eventId: eventKey,
              eventType,
              relatedRecordId: co.obligation.id,
              tenantId: tenant.id,
              recipientName: formatTenantName(tenant),
              recipientRole: 'Tenant',
              recipientContact: tenant.email,
              channel: 'Email',
              status: isAutoSmtp || isGmailMode ? 'Queued' : 'Delivered',
              deliveryProvider: isAutoSmtp
                ? 'SMTP'
                : isGmailMode
                ? 'Gmail'
                : 'Ledger Only',
              subject: `${eventType}: ${unit?.name} — ${co.obligation.rentalPeriodLabel}`,
              messageBody: `Dear ${tenant.firstName || tenant.alias || 'Tenant'},\n\nThis is a reminder regarding ${co.obligation.rentalPeriodLabel} for ${unit?.name}. Outstanding balance: ₦${co.amountOutstanding.toLocaleString()}${partialNote}. Due date: ${co.obligation.dueDate}.\n\nKindly remit payment and share your transfer reference.\n\nRegards,\n${state.property.name}`,
              scheduledAt: new Date().toISOString(),
              attemptedAt: isAutoSmtp || isGmailMode ? undefined : new Date().toISOString(),
              retryCount: 0,
            });
          }
        }
        if (tenant.phone) {
          const k = `${eventKey}::${tenant.phone}::SMS`;
          if (!existingKeys.has(k)) {
            existingKeys.add(k);
            const hasSmsGw = Boolean(integrationStatus?.smsWebhookConfigured);
            const smsProv = integrationStatus?.bulkSmsConfigured
              ? 'BulkSMSLive'
              : hasSmsGw
              ? 'SMS Gateway'
              : 'Ledger Only';
            newlyCreated.push({
              id: uid('ntf'),
              eventId: eventKey,
              eventType,
              relatedRecordId: co.obligation.id,
              tenantId: tenant.id,
              recipientName: formatTenantName(tenant),
              recipientRole: 'Tenant',
              recipientContact: tenant.phone,
              channel: 'SMS',
              status: hasSmsGw ? 'Queued' : 'Sent',
              deliveryProvider: smsProv,
              messageBody: `${eventType}: ${unit?.code} ${co.obligation.rentalPeriodLabel} balance ₦${co.amountOutstanding.toLocaleString()} (Due ${co.obligation.dueDate}).`,
              scheduledAt: new Date().toISOString(),
              attemptedAt: hasSmsGw ? undefined : new Date().toISOString(),
              retryCount: 0,
            });
          }
        }
      }
    }

    if (newlyCreated.length > 0) {
      setState((prev) => ({
        ...prev,
        notifications: [...newlyCreated, ...prev.notifications],
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Notification',
            'batch-run',
            'Scheduled Reminders Processed',
            `Processed reminder schedule for ${prev.referenceDate}: queued/logged ${newlyCreated.length} role-scoped messages.`
          ),
          ...prev.auditLogs,
        ],
      }));
    }

    return {
      createdCount: newlyCreated.length,
      message:
        newlyCreated.length > 0
          ? isGmailMode
            ? `Queued ${newlyCreated.length} reminder(s). Review & approve due Gmail emails below to send.`
            : `Processed ${newlyCreated.length} deduplicated reminder(s) for active unpaid obligations.`
          : 'All eligible reminders for today have already been processed or suppressed.',
    };
  };

  const recordCommitment: RentalContextValue['recordCommitment'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    if (input.promisedAmount <= 0) {
      return { ok: false, error: 'Promised amount must be greater than ₦0.' };
    }
    if (input.obligationIds.length === 0) {
      return { ok: false, error: 'Select at least one open obligation.' };
    }
    const newCom: PaymentCommitment = {
      id: uid('com'),
      tenantId: input.tenantId,
      obligationIds: input.obligationIds,
      promisedAmount: input.promisedAmount,
      promisedDate: input.promisedDate,
      instalments: [{ id: uid('inst'), dueDate: input.promisedDate, amount: input.promisedAmount }],
      status: 'Open',
      dateRecorded: state.referenceDate,
      recordedBy: state.property.managerName,
      notes: input.notes.trim(),
    };
    const tenant = state.tenants.find((t) => t.id === input.tenantId);
    setState((prev) => ({
      ...prev,
      commitments: [newCom, ...prev.commitments],
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Commitment',
          newCom.id,
          'Promise to Pay Recorded',
          `Recorded ₦${input.promisedAmount.toLocaleString()} payment commitment from ${formatTenantName(tenant)} due ${input.promisedDate}.`,
          { newValue: `₦${input.promisedAmount.toLocaleString()} · Due ${input.promisedDate}` }
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true };
  };

  const extendCommitment: RentalContextValue['extendCommitment'] = (
    commitmentId,
    newDate,
    reason
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.commitments.find((c) => c.id === commitmentId);
      if (!target) return prev;
      return {
        ...prev,
        commitments: prev.commitments.map((c) =>
          c.id === commitmentId ? { ...c, extendedUntilDate: newDate } : c
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Commitment',
            commitmentId,
            'Commitment Extended',
            `Extended promise-to-pay deadline to ${newDate}.`,
            { previousValue: target.extendedUntilDate || target.promisedDate, newValue: newDate, reason }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const cancelCommitment: RentalContextValue['cancelCommitment'] = (commitmentId, reason) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.commitments.find((c) => c.id === commitmentId);
      if (!target) return prev;
      return {
        ...prev,
        commitments: prev.commitments.map((c) =>
          c.id === commitmentId ? { ...c, status: 'Cancelled', cancellationReason: reason } : c
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Commitment',
            commitmentId,
            'Commitment Cancelled',
            `Cancelled payment commitment.`,
            { previousValue: target.status, newValue: 'Cancelled', reason }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const recordCommissionPayout: RentalContextValue['recordCommissionPayout'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    if (input.amount <= 0) return { ok: false, error: 'Payout amount must be positive.' };
    const lawyer = state.contacts.find((c) => c.role === 'Lawyer');
    const payout: CommissionPayout = {
      id: uid('cpay'),
      lawyerContactId: lawyer?.id || 'c-lawyer-1',
      amount: input.amount,
      payoutDate: input.payoutDate,
      reference: input.reference.trim(),
      notes: input.notes.trim(),
      recordedBy: state.property.managerName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      commissionPayouts: [payout, ...prev.commissionPayouts],
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Commission',
          payout.id,
          'Commission Payout Recorded',
          `Paid ₦${input.amount.toLocaleString()} commission to ${lawyer?.name || 'Lawyer'} (Ref: ${payout.reference}).`,
          { newValue: `₦${input.amount.toLocaleString()} · ${payout.payoutDate}` }
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true };
  };

  const recordExpense: RentalContextValue['recordExpense'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const validated = buildValidatedExpenseFields(input, stateRef.current.units);
    if (!validated.ok || !validated.fields) {
      return { ok: false, error: validated.error || 'Could not validate expense details.' };
    }
    const exp: PropertyExpense = {
      ...validated.fields,
      id: uid('exp'),
      createdAt: new Date().toISOString(),
    };
    const catLabel = resolveExpenseCategoryLabel(exp);
    const scopeText = exp.scopeLabel || (exp.unitId ? 'Unit' : 'Common Area');
    const purseTag = exp.isNonPropertyOutgoing ? ' · Non-Property Purse' : '';
    setState((prev) => ({
      ...prev,
      expenses: [exp, ...prev.expenses],
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Expense',
          exp.id,
          'Expense Recorded',
          `Recorded ₦${exp.amount.toLocaleString()} outgoing (${catLabel} · ${scopeText}${purseTag}) paid to ${exp.vendor}.`,
          { newValue: `${exp.description} · ₦${exp.amount.toLocaleString()}` }
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true };
  };

  const editExpense: RentalContextValue['editExpense'] = (expenseId, input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyEditExpense(stateRef.current, expenseId, input, uid);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not update expense record.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const recordMaintenance: RentalContextValue['recordMaintenance'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyRecordMaintenanceWithOptionalExpense(stateRef.current, input, uid);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not log maintenance activity.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const editMaintenance: RentalContextValue['editMaintenance'] = (maintenanceId, input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyEditMaintenance(stateRef.current, maintenanceId, input, uid);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not update maintenance ticket.' };
    }
    setState(res.state);
    return { ok: true };
  };

  const updateMaintenanceStatus: RentalContextValue['updateMaintenanceStatus'] = (
    id,
    status,
    resolutionDetails,
    cost
  ) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.maintenance.find((m) => m.id === id);
      if (!target) return prev;
      return {
        ...prev,
        maintenance: prev.maintenance.map((m) =>
          m.id === id
            ? {
                ...m,
                status,
                resolutionDetails: resolutionDetails ?? m.resolutionDetails,
                estimatedOrActualCost: cost ?? m.estimatedOrActualCost,
                resolvedDate: status === 'Resolved' ? prev.referenceDate : m.resolvedDate,
              }
            : m
        ),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Maintenance',
            id,
            'Maintenance Status Updated',
            `Updated maintenance "${target.issue}" to ${status}.`,
            { previousValue: target.status, newValue: status, reason: resolutionDetails }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const commitTenancyImport: RentalContextValue['commitTenancyImport'] = (rows, filename) => {
    if (isReadOnlyRef.current) {
      return { unitsCreated: 0, tenantsCreated: 0, agreementsCreated: 0 };
    }
    let unitsCreated = 0;
    let tenantsCreated = 0;
    let agreementsCreated = 0;

    setState((prev) => {
      const units = [...prev.units];
      const tenants = [...prev.tenants];
      const agreements = [...prev.agreements];
      const obligations = [...prev.obligations];

      for (const r of rows) {
        let unit = units.find((u) => u.code.toLowerCase() === r.unitCode.toLowerCase());
        if (!unit) {
          const cleanFeatures = normalizeFeaturesList(r.features);
          const syncedType = r.apartmentCategory
            ? syncLegacyUnitType(r.unitType, r.apartmentCategory, r.apartmentType)
            : r.unitType;
          unit = {
            id: uid('u'),
            code: r.unitCode,
            name: r.unitName,
            type: syncedType,
            ...(r.apartmentCategory ? { apartmentCategory: r.apartmentCategory } : {}),
            ...(r.apartmentType?.trim() ? { apartmentType: r.apartmentType.trim() } : {}),
            ...(cleanFeatures.length > 0 ? { features: cleanFeatures } : {}),
            floorOrWing: r.floorOrWing,
            occupancyStatus: 'Occupied',
          };
          units.push(unit);
          unitsCreated++;
        }

        let tenant = tenants.find(
          (t) =>
            (r.phone && t.phone.replace(/\s+/g, '') === r.phone.replace(/\s+/g, '')) ||
            (r.email && t.email.toLowerCase() === r.email.toLowerCase())
        );
        if (!tenant) {
          tenant = {
            id: uid('t'),
            firstName: r.firstName,
            lastName: r.lastName,
            alias: r.alias,
            phone: r.phone,
            email: r.email,
            archived: false,
            notificationsPaused: false,
            historicalLateCycles: 0,
            createdAt: new Date().toISOString(),
          };
          tenants.push(tenant);
          tenantsCreated++;
        }

        if (!hasOverlappingActiveAgreement(unit.id, agreements)) {
          const agId = uid('ag');
          agreements.push({
            id: agId,
            tenantId: tenant.id,
            unitId: unit.id,
            status: 'Active',
            rentCycle: 'Yearly',
            agreedRent: r.agreedRent,
            securityLevy: r.securityLevy,
            startDate: r.startDate,
            endDate: r.endDate,
            dueDate: r.dueDate,
            createdAt: new Date().toISOString(),
          });
          obligations.push({
            id: uid('ob'),
            agreementId: agId,
            tenantId: tenant.id,
            unitId: unit.id,
            chargeType: 'Rent',
            rentalPeriodLabel: `${r.startDate.slice(0, 4)} Imported Rent`,
            originalAmount: r.agreedRent,
            dueDate: r.dueDate,
            underReview: false,
            createdAt: new Date().toISOString(),
          });
          if (r.securityLevy > 0) {
            obligations.push({
              id: uid('ob'),
              agreementId: agId,
              tenantId: tenant.id,
              unitId: unit.id,
              chargeType: 'Security Levy',
              rentalPeriodLabel: `${r.startDate.slice(0, 4)} Imported Levy`,
              originalAmount: r.securityLevy,
              dueDate: r.dueDate,
              underReview: false,
              createdAt: new Date().toISOString(),
            });
          }
          agreementsCreated++;
        }
      }

      return {
        ...prev,
        units,
        tenants,
        agreements,
        obligations,
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Import',
            uid('imp'),
            'Tenancy CSV Imported',
            `Imported "${filename}" (${rows.length} rows): +${unitsCreated} units, +${tenantsCreated} tenants, +${agreementsCreated} agreements. External notifications suppressed.`,
            { newValue: `${agreementsCreated} agreements onboarded` }
          ),
          ...prev.auditLogs,
        ],
      };
    });

    return { unitsCreated, tenantsCreated, agreementsCreated };
  };

  const commitPaymentImport: RentalContextValue['commitPaymentImport'] = (
    rows,
    filename,
    createBackfillReceipts
  ) => {
    if (isReadOnlyRef.current) {
      return { paymentsImported: 0, skippedUnmatched: rows.length, totalAmount: 0 };
    }
    let paymentsImported = 0;
    let skippedUnmatched = 0;
    let totalAmount = 0;

    setState((prev) => {
      const payments = [...prev.payments];
      const receiptRequests = [...prev.receiptRequests];
      const commissions = [...prev.commissions];
      const obligations = prev.obligations;

      for (const r of rows) {
        const unit = prev.units.find((u) => u.code.toLowerCase() === r.unitCode.toLowerCase());
        const agreement = unit
          ? prev.agreements.find((a) => a.unitId === unit.id && a.status === 'Active') ||
            prev.agreements.find((a) => a.unitId === unit.id)
          : undefined;
        if (!unit || !agreement) {
          skippedUnmatched++;
          continue;
        }

        const unitObs = obligations
          .filter((o) => o.agreementId === agreement.id)
          .map((o) => computeObligation(o, payments, prev.referenceDate, prev.settings.gracePeriodDays))
          .filter((co) => co.amountOutstanding > 0);

        let rem = r.amount;
        const allocations: PaymentAllocation[] = [];
        for (const co of unitObs) {
          if (rem <= 0) break;
          const alloc = Math.min(rem, co.amountOutstanding);
          if (alloc > 0) {
            allocations.push({ obligationId: co.obligation.id, amount: alloc });
            rem -= alloc;
          }
        }

        const payId = uid('pay');
        const sysRef = `IMP-2026-${String(payments.length + 100).padStart(4, '0')}`;
        payments.unshift({
          id: payId,
          systemRef: sysRef,
          tenantId: agreement.tenantId,
          agreementId: agreement.id,
          unitId: unit.id,
          amount: r.amount,
          dateReceived: r.dateReceived,
          dateRecorded: new Date().toISOString(),
          method: r.method,
          bankReference: r.bankReference,
          status: 'Confirmed',
          allocations,
          unappliedAmount: rem,
          notes: r.notes,
          recordedBy: `${prev.property.managerName} (CSV Import)`,
        });

        const { eligibleRent, commissionAmount } = calculateCommissionOnAllocations(
          allocations,
          obligations,
          prev.settings.lawyerCommissionRatePercent
        );
        if (commissionAmount > 0) {
          commissions.unshift({
            id: uid('comm'),
            paymentId: payId,
            agreementId: agreement.id,
            tenantId: agreement.tenantId,
            ratePercent: prev.settings.lawyerCommissionRatePercent,
            eligibleRentCollected: eligibleRent,
            accruedAmount: commissionAmount,
            createdAt: new Date().toISOString(),
            note: `Imported historical commission (${sysRef})`,
          });
        }

        if (createBackfillReceipts) {
          const issuer = prev.contacts.find((c) => c.isPrimaryReceiptIssuer);
          receiptRequests.unshift({
            id: uid('rcp-req'),
            paymentId: payId,
            paymentRef: sysRef,
            tenantId: agreement.tenantId,
            unitId: unit.id,
            amount: r.amount,
            datePaid: r.dateReceived,
            rentalPeriodCovered: 'Imported Historical Payment',
            securityLevyIncluded: 0,
            remainingBalanceAtPayment: 0,
            issuerContactId: issuer?.id || 'c-issuer-1',
            status: 'Created',
            createdAt: new Date().toISOString(),
            slaDeadlineAt: new Date().toISOString(),
          });
        }

        paymentsImported++;
        totalAmount += r.amount;
      }

      return {
        ...prev,
        payments,
        receiptRequests,
        commissions,
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Import',
            uid('imp'),
            'Historical Payments Imported',
            `Imported "${filename}": ${paymentsImported} payment(s) totaling ₦${totalAmount.toLocaleString()} (${skippedUnmatched} skipped).`,
            { newValue: `₦${totalAmount.toLocaleString()} · Backfill receipts: ${createBackfillReceipts}` }
          ),
          ...prev.auditLogs,
        ],
      };
    });

    return { paymentsImported, skippedUnmatched, totalAmount };
  };

  const updateSettings: RentalContextValue['updateSettings'] = (patch, reason) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Settings',
          'system-settings',
          'Settings Updated',
          `Updated property operating rules (${Object.keys(patch).join(', ')}).`,
          { newValue: JSON.stringify(patch), reason }
        ),
        ...prev.auditLogs,
      ],
    }));
  };

  const updatePropertyProfile: RentalContextValue['updatePropertyProfile'] = (patch) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => ({
      ...prev,
      property: { ...prev.property, ...patch },
      auditLogs: [
        makeAudit(
          prev.property.managerName,
          'Property',
          prev.property.id,
          'Property Profile Updated',
          `Updated property metadata (${Object.keys(patch).join(', ')}).`
        ),
        ...prev.auditLogs,
      ],
    }));
  };

  const addCustomPaymentCategory: RentalContextValue['addCustomPaymentCategory'] = (input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const label = input.label.trim();
    if (!label) {
      return { ok: false, error: 'Category name is required.' };
    }
    const lower = label.toLowerCase();
    const current = stateRef.current;
    const existingList = current.settings.customPaymentCategories ?? [];
    if (
      lower === 'rent' ||
      lower === 'annual rent' ||
      lower === 'security levy' ||
      existingList.some((c) => c.label.trim().toLowerCase() === lower)
    ) {
      return { ok: false, error: `Category "${label}" already exists.` };
    }
    const parsedDefault = Number(input.defaultAmount);
    const category: PaymentCategoryDefinition = {
      id: uid('cat'),
      label,
      ...(Number.isFinite(parsedDefault) && parsedDefault > 0
        ? { defaultAmount: Math.round(parsedDefault * 100) / 100 }
        : {}),
      commissionEligible: Boolean(input.commissionEligible),
      createdAt: new Date().toISOString(),
    };
    const nextState: RentalAppState = {
      ...current,
      settings: {
        ...current.settings,
        customPaymentCategories: [...existingList, category],
      },
      auditLogs: [
        makeAudit(
          current.property.managerName,
          'Settings',
          category.id,
          'Custom Payment Category Added',
          `Added payment category "${category.label}" (${category.commissionEligible ? 'commission-eligible' : 'no lawyer commission'}).`,
          { newValue: `${category.label}${category.defaultAmount ? ` · Default ₦${category.defaultAmount.toLocaleString()}` : ''}` }
        ),
        ...current.auditLogs,
      ],
    };
    stateRef.current = nextState;
    setState(nextState);
    return { ok: true, category };
  };

  const deleteCustomPaymentCategory: RentalContextValue['deleteCustomPaymentCategory'] = (categoryId) => {
    if (isReadOnlyRef.current) return;
    const current = stateRef.current;
    const existingList = current.settings.customPaymentCategories ?? [];
    const target = existingList.find((c) => c.id === categoryId);
    if (!target) return;
    const nextState: RentalAppState = {
      ...current,
      settings: {
        ...current.settings,
        customPaymentCategories: existingList.filter((c) => c.id !== categoryId),
      },
      auditLogs: [
        makeAudit(
          current.property.managerName,
          'Settings',
          categoryId,
          'Custom Payment Category Removed',
          `Removed custom payment category "${target.label}".`,
          { previousValue: target.label }
        ),
        ...current.auditLogs,
      ],
    };
    stateRef.current = nextState;
    setState(nextState);
  };

  const cleanSampleTenantContacts: RentalContextValue['cleanSampleTenantContacts'] = () => {
    if (isReadOnlyRef.current) return { cleanedCount: 0 };
    const current = stateRef.current;
    const { tenants: cleanedTenants, cleanedCount } = stripSyntheticTenantContacts(current.tenants);
    if (cleanedCount === 0) {
      return { cleanedCount: 0 };
    }
    const nextState: RentalAppState = {
      ...current,
      tenants: cleanedTenants,
      auditLogs: [
        makeAudit(
          current.property.managerName,
          'Settings',
          'sample-contact-cleanup',
          'Cleaned Sample Contacts',
          `Removed synthetic placeholder phones/emails from ${cleanedCount} tenant record(s); preserved all ledger entries.`,
          { newValue: `${cleanedCount} tenant(s) cleared` }
        ),
        ...current.auditLogs,
      ],
    };
    stateRef.current = nextState;
    setState(nextState);
    return { cleanedCount };
  };

  const saveSmsTemplate: RentalContextValue['saveSmsTemplate'] = useCallback((input) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const nameTrim = input.name.trim();
    const bodyTrim = input.body.trim();
    if (!nameTrim) {
      return { ok: false, error: 'Template name is required.' };
    }
    if (!bodyTrim) {
      return { ok: false, error: 'SMS template message body cannot be empty.' };
    }

    const nowIso = new Date().toISOString();
    const tplId = input.id || uid('tpl-sms');
    const saved: SmsTemplate = {
      id: tplId,
      name: nameTrim,
      category: input.category,
      body: bodyTrim,
      updatedAt: nowIso,
    };

    setState((prev) => {
      const existing = prev.smsTemplates.find((t) => t.id === tplId);
      const nextTemplates = existing
        ? prev.smsTemplates.map((t) => (t.id === tplId ? saved : t))
        : [saved, ...prev.smsTemplates];
      return {
        ...prev,
        smsTemplates: nextTemplates,
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Template',
            tplId,
            existing ? 'SMS Template Updated' : 'SMS Template Created',
            `${existing ? 'Updated' : 'Created'} reusable SMS template "${saved.name}" (${saved.category}).`,
            existing
              ? { previousValue: existing.body.slice(0, 80), newValue: saved.body.slice(0, 80) }
              : { newValue: `${saved.category}: ${saved.name}` }
          ),
          ...prev.auditLogs,
        ],
      };
    });

    return { ok: true, id: tplId };
  }, []);

  const deleteSmsTemplate: RentalContextValue['deleteSmsTemplate'] = useCallback((templateId) => {
    if (isReadOnlyRef.current) return;
    setState((prev) => {
      const target = prev.smsTemplates.find((t) => t.id === templateId);
      if (!target) return prev;
      return {
        ...prev,
        smsTemplates: prev.smsTemplates.filter((t) => t.id !== templateId),
        auditLogs: [
          makeAudit(
            prev.property.managerName,
            'Template',
            templateId,
            'SMS Template Deleted',
            `Deleted reusable SMS template "${target.name}" (${target.category}).`,
            { previousValue: target.name }
          ),
          ...prev.auditLogs,
        ],
      };
    });
  }, []);

  const addContact: RentalContextValue['addContact'] = (contact) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyStakeholderCreate(stateRef.current, contact, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not add stakeholder contact.' };
    }
    stateRef.current = res.state;
    setState(res.state);
    return { ok: true };
  };

  const updateContact: RentalContextValue['updateContact'] = (id, patch) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyStakeholderUpdate(stateRef.current, id, patch, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not update stakeholder contact.' };
    }
    stateRef.current = res.state;
    setState(res.state);
    return { ok: true };
  };

  const deleteContact: RentalContextValue['deleteContact'] = (id) => {
    if (isReadOnlyRef.current) return { ok: false, error: READ_ONLY_ERROR };
    const res = applyStakeholderDelete(stateRef.current, id, uid);
    if (!res.ok || !res.state) {
      return { ok: false, error: res.error || 'Could not remove stakeholder contact.' };
    }
    stateRef.current = res.state;
    setState(res.state);
    return { ok: true };
  };

  const addAuthorizedViewer: RentalContextValue['addAuthorizedViewer'] = (rawEmail) => {
    if (workspaceRole !== 'admin' || isReadOnlyRef.current) {
      return { ok: false, error: READ_ONLY_ERROR };
    }
    const email = normalizeViewerEmail(rawEmail);
    if (!isValidViewerEmail(email)) {
      return { ok: false, error: 'Enter a valid Gmail/email address for the read-only viewer.' };
    }
    const current = stateRef.current;
    const ownerEmail = normalizeViewerEmail(gmailUser?.email || current.property.managerEmail || '');
    if (ownerEmail && email === ownerEmail) {
      return { ok: false, error: 'The workspace admin account already has full administrative access.' };
    }
    const existing = current.viewerEmails ?? [];
    if (existing.includes(email)) {
      return { ok: false, error: `${email} is already listed as a read-only viewer.` };
    }
    if (existing.length >= 25) {
      return { ok: false, error: 'Maximum of 25 read-only viewer accounts supported.' };
    }
    const nextViewers = [...existing, email];
    const nextState: RentalAppState = {
      ...current,
      viewerEmails: nextViewers,
      auditLogs: [
        makeAudit(
          current.property.managerName,
          'Settings',
          'viewer-acl',
          'Read-Only Viewer Added',
          `Granted non-administrative read-only dashboard access to ${email}.`,
          { newValue: email }
        ),
        ...current.auditLogs,
      ],
    };
    stateRef.current = nextState;
    setState(nextState);
    return { ok: true };
  };

  const removeAuthorizedViewer: RentalContextValue['removeAuthorizedViewer'] = (rawEmail) => {
    if (workspaceRole !== 'admin' || isReadOnlyRef.current) {
      return { ok: false, error: READ_ONLY_ERROR };
    }
    const email = normalizeViewerEmail(rawEmail);
    const current = stateRef.current;
    const existing = current.viewerEmails ?? [];
    if (!existing.includes(email)) {
      return { ok: false, error: 'Viewer email not found.' };
    }
    const nextViewers = existing.filter((e) => e !== email);
    const nextState: RentalAppState = {
      ...current,
      viewerEmails: nextViewers,
      auditLogs: [
        makeAudit(
          current.property.managerName,
          'Settings',
          'viewer-acl',
          'Read-Only Viewer Removed',
          `Revoked read-only dashboard access for ${email}.`,
          { previousValue: email }
        ),
        ...current.auditLogs,
      ],
    };
    stateRef.current = nextState;
    setState(nextState);
    return { ok: true };
  };

  const resetDemoData = () => {
    if (isReadOnlyRef.current) return;
    localStorage.removeItem(STORAGE_KEY);
    setState(hydrateRentalState(SEED_STATE));
  };

  return (
    <RentalContext.Provider
      value={{
        state,
        workspaceRole,
        activeWorkspaceId,
        requestedSharedWorkspaceId,
        viewerAccessStatus: viewerDecision.status,
        viewerAccessError,
        canToggleViewerPreview: viewerDecision.canToggleViewerPreview,
        openOwnWorkspace,
        viewerPreviewMode,
        setViewerPreviewMode,
        isReadOnlyViewer,
        viewerSummary,
        cloudSyncError,
        isRetryingCloudSync,
        clearCloudSyncError,
        retryCloudSync,
        computedObligations,
        effectiveReceipts,
        evaluatedCommitments,
        tenantBehaviours,
        summaryMetrics,
        ageingSummary,
        dueScheduledNotifications,
        scheduledCount,
        activeTab,
        setActiveTab,
        selectedTenantIdForDrawer,
        setSelectedTenantIdForDrawer,
        openRecordPaymentModal,
        setOpenRecordPaymentModal,
        preselectedTenantForPayment,
        setPreselectedTenantForPayment,
        preselectedObligationIdForPayment,
        setPreselectedObligationIdForPayment,
        editingPaymentId,
        setEditingPaymentId,
        composerOpen,
        setComposerOpen,
        composerPrefill,
        openComposerFor,
        calendarSyncOpen,
        calendarSyncTenantId,
        openCalendarSyncFor,
        closeCalendarSync,
        logAuditEvent,
        createUnit,
        updateUnitStatus,
        updateUnitDetailsAndOccupant,
        deleteUnit,
        createTenant,
        updateTenant,
        updateTenantDetailsAndOccupancy,
        deleteTenant,
        toggleTenantNotificationPause,
        overrideTenantBehaviour,
        createAgreement,
        renewAgreement,
        toggleObligationReview,
        recordPayment,
        editPayment,
        createCycleObligation,
        reversePayment,
        restorePayment,
        deletePayment,
        acknowledgeReceipt,
        issueReceipt,
        cancelReceipt,
        retryNotification,
        appendNotifications,
        updateNotificationRecord,
        cancelScheduledNotification,
        rescheduleNotification,
        runScheduledReminders,
        recordCommitment,
        extendCommitment,
        cancelCommitment,
        recordCommissionPayout,
        recordExpense,
        editExpense,
        recordMaintenance,
        editMaintenance,
        updateMaintenanceStatus,
        commitTenancyImport,
        commitPaymentImport,
        updateSettings,
        updatePropertyProfile,
        addCustomPaymentCategory,
        deleteCustomPaymentCategory,
        cleanSampleTenantContacts,
        saveSmsTemplate,
        deleteSmsTemplate,
        addContact,
        updateContact,
        deleteContact,
        addAuthorizedViewer,
        removeAuthorizedViewer,
        resetDemoData,
      }}
    >
      {children}
    </RentalContext.Provider>
  );
}

export function useRentalStore(): RentalContextValue {
  const ctx = useContext(RentalContext);
  if (!ctx) throw new Error('useRentalStore must be used inside RentalProvider');
  return ctx;
}

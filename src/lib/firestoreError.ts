import { auth } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CloudSyncErrorSummary {
  message: string;
  isPermissionError: boolean;
  isOfflineError: boolean;
  rawDetail: string;
  occurredAt: string;
}

export function formatCloudSyncError(error: unknown): CloudSyncErrorSummary {
  const raw = error instanceof Error ? error.message : String(error || 'Unknown cloud sync error');
  let underlying = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      underlying = parsed.error.trim();
    }
  } catch {
    // raw message is not JSON
  }

  const lower = underlying.toLowerCase();
  const isPermissionError =
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission denied');
  const isOfflineError =
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('unavailable');

  let message =
    'Could not sync recent changes to the cloud. Your local property ledger remains safely saved on this device.';
  if (isPermissionError) {
    message =
      'Cloud sync was blocked by workspace permissions. Your local changes are preserved — verify your signed-in Google account in Settings or retry sync.';
  } else if (isOfflineError) {
    message =
      'You appear to be offline or have an unstable connection. Your local changes are safely saved and can be synced once reconnected.';
  }

  return {
    message,
    isPermissionError,
    isOfflineError,
    rawDetail: underlying,
    occurredAt: new Date().toISOString(),
  };
}


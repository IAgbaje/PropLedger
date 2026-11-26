export type ViewerAccessStatus =
  | 'idle'
  | 'checking'
  | 'sign-in-required'
  | 'unauthorized'
  | 'ready';

export interface ParsedWorkspaceUrl {
  requestedSharedWorkspaceId: string | null;
  forceOwnWorkspace: boolean;
  requestedReadOnlyParam: boolean;
}

export interface ViewerAccessDecisionInput {
  requestedSharedWorkspaceId: string | null;
  forceOwnWorkspace: boolean;
  authReady: boolean;
  signedInUid: string | null;
  emailVerified: boolean;
  checkedSharedLookup: boolean;
  authorizedSharedWorkspaceId: string | null;
}

export interface ViewerAccessDecision {
  status: ViewerAccessStatus;
  allowPortfolioRender: boolean;
  isExternalSharedTarget: boolean;
  canToggleViewerPreview: boolean;
}

export function parseWorkspaceUrlParams(search: string): ParsedWorkspaceUrl {
  try {
    const params = new URLSearchParams(search);
    const rawWorkspace = (params.get('workspace') || '').trim();
    const forceOwnWorkspace = rawWorkspace === 'own';
    const requestedSharedWorkspaceId =
      rawWorkspace && rawWorkspace !== 'own' ? rawWorkspace : null;
    const requestedReadOnlyParam = params.get('view') === 'readonly';

    return {
      requestedSharedWorkspaceId,
      forceOwnWorkspace,
      requestedReadOnlyParam,
    };
  } catch {
    return {
      requestedSharedWorkspaceId: null,
      forceOwnWorkspace: false,
      requestedReadOnlyParam: false,
    };
  }
}

export function resolveViewerAccessDecision(
  input: ViewerAccessDecisionInput
): ViewerAccessDecision {
  const {
    requestedSharedWorkspaceId,
    forceOwnWorkspace,
    authReady,
    signedInUid,
    emailVerified,
    checkedSharedLookup,
    authorizedSharedWorkspaceId,
  } = input;

  if (forceOwnWorkspace || !requestedSharedWorkspaceId) {
    if (authorizedSharedWorkspaceId) {
      return {
        status: 'ready',
        allowPortfolioRender: true,
        isExternalSharedTarget: true,
        canToggleViewerPreview: false,
      };
    }
    return {
      status: 'idle',
      allowPortfolioRender: true,
      isExternalSharedTarget: false,
      canToggleViewerPreview: true,
    };
  }

  // Explicit ?workspace=<ownerUid> target
  if (!authReady) {
    return {
      status: 'checking',
      allowPortfolioRender: false,
      isExternalSharedTarget: true,
      canToggleViewerPreview: false,
    };
  }

  if (!signedInUid || !emailVerified) {
    return {
      status: 'sign-in-required',
      allowPortfolioRender: false,
      isExternalSharedTarget: true,
      canToggleViewerPreview: false,
    };
  }

  // Owner opening their own shared link gets full admin workspace + optional read-only preview toggle
  if (signedInUid === requestedSharedWorkspaceId) {
    return {
      status: 'ready',
      allowPortfolioRender: true,
      isExternalSharedTarget: false,
      canToggleViewerPreview: true,
    };
  }

  if (!checkedSharedLookup) {
    return {
      status: 'checking',
      allowPortfolioRender: false,
      isExternalSharedTarget: true,
      canToggleViewerPreview: false,
    };
  }

  if (authorizedSharedWorkspaceId === requestedSharedWorkspaceId) {
    return {
      status: 'ready',
      allowPortfolioRender: true,
      isExternalSharedTarget: true,
      canToggleViewerPreview: false,
    };
  }

  return {
    status: 'unauthorized',
    allowPortfolioRender: false,
    isExternalSharedTarget: true,
    canToggleViewerPreview: false,
  };
}

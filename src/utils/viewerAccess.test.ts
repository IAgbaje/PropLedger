import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkspaceUrlParams, resolveViewerAccessDecision } from './viewerAccess';

test('parseWorkspaceUrlParams extracts workspace id, own override, and readonly flag', () => {
  assert.deepEqual(parseWorkspaceUrlParams(''), {
    requestedSharedWorkspaceId: null,
    forceOwnWorkspace: false,
    requestedReadOnlyParam: false,
  });

  assert.deepEqual(parseWorkspaceUrlParams('?workspace=owner123&view=readonly'), {
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    requestedReadOnlyParam: true,
  });

  assert.deepEqual(parseWorkspaceUrlParams('?workspace=own&view=readonly'), {
    requestedSharedWorkspaceId: null,
    forceOwnWorkspace: true,
    requestedReadOnlyParam: true,
  });

  assert.deepEqual(parseWorkspaceUrlParams('?view=readonly'), {
    requestedSharedWorkspaceId: null,
    forceOwnWorkspace: false,
    requestedReadOnlyParam: true,
  });
});

test('resolveViewerAccessDecision gates shared workspace link while checking or signed out', () => {
  const checking = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    authReady: false,
    signedInUid: null,
    emailVerified: false,
    checkedSharedLookup: false,
    authorizedSharedWorkspaceId: null,
  });
  assert.equal(checking.status, 'checking');
  assert.equal(checking.allowPortfolioRender, false);
  assert.equal(checking.canToggleViewerPreview, false);

  const signedOut = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    authReady: true,
    signedInUid: null,
    emailVerified: false,
    checkedSharedLookup: false,
    authorizedSharedWorkspaceId: null,
  });
  assert.equal(signedOut.status, 'sign-in-required');
  assert.equal(signedOut.allowPortfolioRender, false);
  assert.equal(signedOut.isExternalSharedTarget, true);
  assert.equal(signedOut.canToggleViewerPreview, false);
});

test('resolveViewerAccessDecision blocks unauthorized Google account and allows authorized viewer', () => {
  const unauthorized = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    authReady: true,
    signedInUid: 'stranger999',
    emailVerified: true,
    checkedSharedLookup: true,
    authorizedSharedWorkspaceId: null,
  });
  assert.equal(unauthorized.status, 'unauthorized');
  assert.equal(unauthorized.allowPortfolioRender, false);
  assert.equal(unauthorized.canToggleViewerPreview, false);

  const authorized = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    authReady: true,
    signedInUid: 'partner456',
    emailVerified: true,
    checkedSharedLookup: true,
    authorizedSharedWorkspaceId: 'owner123',
  });
  assert.equal(authorized.status, 'ready');
  assert.equal(authorized.allowPortfolioRender, true);
  assert.equal(authorized.isExternalSharedTarget, true);
  assert.equal(authorized.canToggleViewerPreview, false);
});

test('resolveViewerAccessDecision allows owner self-preview and bare local readonly preview', () => {
  const ownerSelf = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: 'owner123',
    forceOwnWorkspace: false,
    authReady: true,
    signedInUid: 'owner123',
    emailVerified: true,
    checkedSharedLookup: false,
    authorizedSharedWorkspaceId: null,
  });
  assert.equal(ownerSelf.status, 'ready');
  assert.equal(ownerSelf.allowPortfolioRender, true);
  assert.equal(ownerSelf.isExternalSharedTarget, false);
  assert.equal(ownerSelf.canToggleViewerPreview, true);

  const bareReadonly = resolveViewerAccessDecision({
    requestedSharedWorkspaceId: null,
    forceOwnWorkspace: false,
    authReady: true,
    signedInUid: null,
    emailVerified: false,
    checkedSharedLookup: false,
    authorizedSharedWorkspaceId: null,
  });
  assert.equal(bareReadonly.status, 'idle');
  assert.equal(bareReadonly.allowPortfolioRender, true);
  assert.equal(bareReadonly.canToggleViewerPreview, true);
});

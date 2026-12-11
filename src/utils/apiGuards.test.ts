import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateRequest,
  buildSecurityHeaders,
  createWindowedCounter,
  dayBucket,
  evaluateRateLimit,
  extractBearerToken,
  type VerifiedIdentity,
} from './apiGuards';

const verified: VerifiedIdentity = { uid: 'userA', email: 'a@example.com', emailVerified: true };
const okVerifier = async () => verified;
const throwingVerifier = async () => {
  throw new Error('invalid token');
};

test('extractBearerToken parses only well-formed Bearer headers', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('bearer abc'), 'abc'); // case-insensitive scheme
  assert.equal(extractBearerToken('Bearer    spaced'), 'spaced');
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(extractBearerToken('Bearer '), null);
  assert.equal(extractBearerToken('abc'), null);
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken(null), null);
});

test('authenticateRequest rejects a missing token as 401 (fail closed)', async () => {
  const res = await authenticateRequest(undefined, okVerifier);
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.equal(res.needsReauth, true);
  assert.equal(res.identity, undefined);
});

test('authenticateRequest rejects when the verifier throws (forged/expired token)', async () => {
  const res = await authenticateRequest('Bearer forged', throwingVerifier);
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.equal(res.needsReauth, true);
});

test('authenticateRequest rejects an unverified email as 403, not 401', async () => {
  const res = await authenticateRequest('Bearer good', async () => ({
    uid: 'userA',
    email: 'a@example.com',
    emailVerified: false,
  }));
  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.notEqual(res.needsReauth, true);
});

test('authenticateRequest rejects an identity with no uid', async () => {
  const res = await authenticateRequest('Bearer good', async () => ({
    uid: '',
    email: null,
    emailVerified: true,
  }));
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
});

test('authenticateRequest accepts a verified identity and returns it', async () => {
  const res = await authenticateRequest('Bearer good', okVerifier);
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.deepEqual(res.identity, verified);
});

test('evaluateRateLimit allows up to max then denies within the window', () => {
  const counter = createWindowedCounter();
  const opts = { windowMs: 60_000, max: 3 };
  let now = 1_000_000;
  assert.equal(evaluateRateLimit(counter, 'userA', now, opts).allowed, true); // 1
  assert.equal(evaluateRateLimit(counter, 'userA', now, opts).allowed, true); // 2
  const third = evaluateRateLimit(counter, 'userA', now, opts);
  assert.equal(third.allowed, true); // 3
  assert.equal(third.remaining, 0);
  const fourth = evaluateRateLimit(counter, 'userA', now, opts);
  assert.equal(fourth.allowed, false); // 4 -> denied
  assert.ok(fourth.retryAfterSeconds > 0);
});

test('evaluateRateLimit isolates keys and recovers after the window elapses', () => {
  const counter = createWindowedCounter();
  const opts = { windowMs: 60_000, max: 1 };
  const now = 2_000_000;
  assert.equal(evaluateRateLimit(counter, 'userA', now, opts).allowed, true);
  assert.equal(evaluateRateLimit(counter, 'userA', now, opts).allowed, false);
  // Different key is unaffected
  assert.equal(evaluateRateLimit(counter, 'userB', now, opts).allowed, true);
  // After the window, userA is allowed again
  assert.equal(evaluateRateLimit(counter, 'userA', now + 60_001, opts).allowed, true);
});

test('windowed counter peek does not consume budget; record does', () => {
  const counter = createWindowedCounter();
  const now = 3_000_000;
  const win = 24 * 60 * 60 * 1000;
  assert.equal(counter.count('2026-12-11', now, win), 0);
  assert.equal(counter.count('2026-12-11', now, win), 0); // peek is idempotent
  assert.equal(counter.record('2026-12-11', now, win), 1);
  assert.equal(counter.count('2026-12-11', now, win), 1);
});

test('dayBucket produces a stable UTC day key', () => {
  const ms = Date.UTC(2026, 11, 11, 23, 59, 0);
  assert.equal(dayBucket(ms), '2026-12-11');
  assert.equal(dayBucket(Date.UTC(2026, 11, 12, 0, 1, 0)), '2026-12-12');
});

test('buildSecurityHeaders sets safe defaults and HSTS only in production', () => {
  const dev = buildSecurityHeaders({ isProduction: false });
  assert.equal(dev['X-Content-Type-Options'], 'nosniff');
  assert.equal(dev['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal('Strict-Transport-Security' in dev, false);
  // Must not frame-bust: the applet may be embedded cross-origin.
  assert.equal('X-Frame-Options' in dev, false);

  const prod = buildSecurityHeaders({ isProduction: true });
  assert.ok(prod['Strict-Transport-Security'].includes('max-age='));
});

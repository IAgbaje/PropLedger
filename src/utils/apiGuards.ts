// Pure, framework-agnostic guards for the PropLedger server API layer.
//
// These helpers hold the security *decisions* (authentication outcome, rate-limit
// verdict, response headers) as pure functions so they can be unit-tested without
// Express or Firebase. server.ts wires them to the HTTP layer.
//
// Design rule: every decision here FAILS CLOSED. A missing/invalid token, a verifier
// that throws, or an unverified email all deny access — never fall through to "allow".

export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

/**
 * Verifies a raw bearer token and resolves the caller's identity.
 * Implementations throw on any invalid/expired/forged token.
 */
export type TokenVerifier = (token: string) => Promise<VerifiedIdentity>;

export interface AuthResult {
  ok: boolean;
  status: number;
  identity?: VerifiedIdentity;
  error?: string;
  needsReauth?: boolean;
}

/** Extracts the token from an `Authorization: Bearer <token>` header. */
export function extractBearerToken(authHeader: string | undefined | null): string | null {
  if (typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Authenticates a request given its Authorization header and a token verifier.
 * Returns a typed decision; callers map `status`/`error` onto the HTTP response.
 */
export async function authenticateRequest(
  authHeader: string | undefined | null,
  verify: TokenVerifier
): Promise<AuthResult> {
  const token = extractBearerToken(authHeader);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Sign in and retry.',
      needsReauth: true,
    };
  }

  let identity: VerifiedIdentity;
  try {
    identity = await verify(token);
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired session. Please sign in again.',
      needsReauth: true,
    };
  }

  if (!identity || typeof identity.uid !== 'string' || identity.uid.length === 0) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired session. Please sign in again.',
      needsReauth: true,
    };
  }

  if (!identity.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'A verified email address is required to use this feature.',
    };
  }

  return { ok: true, status: 200, identity };
}

// --- Rate limiting / spend caps -------------------------------------------------
//
// A windowed counter keyed by an arbitrary string (uid, ip, or a day bucket).
// In-memory and per-process: on multi-instance deploys it is a per-instance
// backstop, not a global quota. It is intentionally simple and dependency-free;
// a durable store (Firestore/Redis) can replace it later behind the same shape.

export interface WindowedCounter {
  /** Record one hit for `key` at `nowMs` and return the live count within `windowMs`. */
  record(key: string, nowMs: number, windowMs: number): number;
  /** Peek the live count within `windowMs` without recording a hit. */
  count(key: string, nowMs: number, windowMs: number): number;
  reset(): void;
}

export function createWindowedCounter(): WindowedCounter {
  const hits = new Map<string, number[]>();
  const prune = (key: string, nowMs: number, windowMs: number): number[] => {
    const arr = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
    if (arr.length > 0) hits.set(key, arr);
    else hits.delete(key);
    return arr;
  };
  return {
    record(key, nowMs, windowMs) {
      const arr = prune(key, nowMs, windowMs);
      arr.push(nowMs);
      hits.set(key, arr);
      return arr.length;
    },
    count(key, nowMs, windowMs) {
      return prune(key, nowMs, windowMs).length;
    },
    reset() {
      hits.clear();
    },
  };
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Records a hit and decides whether the request is within `max` per `windowMs`.
 * The hit is recorded regardless so sustained abuse keeps tripping the limit.
 */
export function evaluateRateLimit(
  counter: WindowedCounter,
  key: string,
  nowMs: number,
  opts: { windowMs: number; max: number }
): RateLimitDecision {
  const count = counter.record(key, nowMs, opts.windowMs);
  const allowed = count <= opts.max;
  return {
    allowed,
    remaining: Math.max(0, opts.max - count),
    retryAfterSeconds: allowed ? 0 : Math.ceil(opts.windowMs / 1000),
  };
}

/** UTC day bucket (YYYY-MM-DD) used as the key for a daily spend cap. */
export function dayBucket(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

// --- Security headers -----------------------------------------------------------
//
// Only headers that cannot break the AI Studio applet (which may be embedded in a
// cross-origin iframe) are set here. Frame-ancestors / X-Frame-Options and a strict
// CSP are deliberately NOT set until the embedding origin is known — see the review
// doc for the follow-up.

export function buildSecurityHeaders(opts?: { isProduction?: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'off',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  };
  if (opts?.isProduction) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

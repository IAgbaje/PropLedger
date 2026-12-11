# PropLedger — Security & Reliability Review (tracked findings)

_Review date: 2026-12-11 · Reviewer role: PM / QA / cybersecurity · Baseline: `security_spec.md`, PRD v1.1_

Status legend: ✅ fixed in this branch · 🟡 open · ⬜ not started
Severity: **P0** critical · **P1** high · **P2** medium

---

## P0 — Critical

### [P0-1] ✅ Server integration endpoints had no authentication
**Was:** `/api/ai/*`, `/api/integrations/sms/*`, `/api/integrations/smtp/*`, `/api/integrations/status` in `server.ts` authorized on network reachability only. Any reachable caller could send SMS on the owner's BulkSMSLive credits (smishing under the `PropLedger` sender ID, DND-forced), send email through the owner's SMTP relay, and drain the Gemini key. Client sent no auth header (`emailClient.ts`).
**Fix (this branch):**
- Firebase Admin `verifyIdToken` on every sensitive route via `requireVerifiedUser` (`server.ts`), using pure, tested guards in `src/utils/apiGuards.ts`. **Fails closed**: missing/forged token → 401, unverified email → 403, Admin init failure → integrations disabled.
- Client attaches the caller's Firebase ID token (`emailClient.ts` `authHeaders`); Gmail/Calendar keep forwarding the user's own Google OAuth token.
- Verified end-to-end: unauthenticated + bogus-token calls to sms/smtp/ai/status all return 401.
**Residual / follow-up:** per-request auth proves *identity*; it does not yet prove the caller is the *owner of the workspace the message concerns*. See [P1-6].

### [P0-2] ✅ No rate limiting or spend cap on cost-bearing endpoints
**Fix:** per-uid sliding-window rate limits on AI (30/5min), SMS send (60/5min), SMTP send (60/5min), balance/report/status; plus a per-workspace **daily SMS cap** (`SMS_DAILY_CAP`, default 300) counted on real provider success only. In-memory/per-instance — see follow-up.
**Follow-up (🟡):** on multi-instance Cloud Run this is a per-instance backstop. Move the counter behind a shared store (Firestore counter doc or Redis) for a true global quota. The `WindowedCounter` interface in `apiGuards.ts` is the seam.

---

## P1 — High

### [P1-1] ✅ No baseline security headers
**Fix:** `securityHeaders` middleware sets `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, and HSTS in production.
**Follow-up (🟡):** add a Content-Security-Policy and clickjacking protection (`frame-ancestors` / `X-Frame-Options`) **once the AI Studio embedding origin is confirmed** — set too early these break the applet iframe. Scope: allow self + Google fonts/APIs + Firebase; test embedded.

### [P1-2] 🟡 Last-write-wins sync → silent data loss on a financial ledger
Store loads once at sign-in then writes deltas on every change (`RentalStore.tsx:788`); no `onSnapshot`, no version/`updatedAt` conflict check. Two concurrent owner sessions can silently clobber each other. **Fix options:** realtime listeners, or optimistic-concurrency guard (reject when server `updatedAt` advanced) + a visible "another session is active / reload" banner. Add debounce to the delta writer.

### [P1-3] 🟡 Firebase App Check disabled
`recaptchaSiteKey` empty (`firebase-applet-config.json`). The public web `apiKey` is expected to be public, but without App Check the project's Auth/Firestore endpoints are callable by any script. Enable reCAPTCHA Enterprise App Check as defense-in-depth. (Server-side token verification is now in place; App Check hardens the client/auth layer.)

### [P1-4] 🟡 Viewer `list` authorization depends on a best-effort client batch
`list` reads each child doc's own `viewerEmails` (rules:583/648), while single-doc `get` reads the workspace live. Revocation re-propagates to children on change (`firestoreLedger.ts:500,529`) — but only if the multi-chunk client batch fully succeeds. A mid-batch failure leaves stale `viewerEmails` → a revoked viewer keeps `list` access to some docs. **Fix:** move viewer add/remove to a Cloud Function so revocation is atomic and not dependent on the revoking client staying online.

### [P1-5] 🟡 Gemini model id likely invalid / unverified
`model: 'gemini-4-hydrogen'` (`server.ts`). If not a valid AI Studio alias, every AI call 404s at runtime (not covered by tests). Verify against the live platform and centralize in one env-backed constant.

### [P1-6] 🟡 Per-message authorization (not just authentication)
Now that identity is verified, add: the SMS/SMTP/AI handlers should confirm the caller is the owner of (or an authorized sender for) the workspace whose data is being acted on, and stamp each send with the caller `uid` for audit. Prevents a signed-in non-owner from spending another workspace's credits.

---

## P2 — Medium

- **[P2-1] ✅ CSV parser fragility** (`rentalEngine.ts` `parseCsvText`): rewritten as a single-pass RFC 4180 scanner that handles embedded commas, embedded newlines, doubled-quote escaping (`""`→`"`), and CRLF/LF/CR — fixing silent column misalignment on financial imports. Trim/blank-line behaviour preserved so existing imports are unaffected. Added 4 parser tests with quote/newline/CRLF fixtures.
- **[P2-2] 🟡 Frozen, TZ-naive clock** (`RentalStore.tsx:803`): `nowIso = referenceDate + 'T12:58:00Z'` drives SLA/overdue/quiet-hours against a hardcoded UTC time while the property is WAT (UTC+1). Decide real-clock vs. reference-date simulation; make TZ-aware (`Africa/Lagos`).
- **[P2-3] ✅ No `test` script / CI**: added `test`, `typecheck`, and `check` scripts to `package.json`. **Follow-up (🟡):** add a GitHub Action running `bun run check` + the `firestore.rules` emulator tests on PRs.
- **[P2-4] ✅ Upstream error passthrough** (`server.ts` `extractErrorDetails`): now logs the full error server-side and returns only a generic, status-appropriate message to the client (401/403, 429, other 4xx, 5xx), so socket errors, internal hosts/IPs and upstream URLs no longer leak to the browser. Deliberate provider validation messages (Gmail/Calendar/SMS) are returned directly at the call sites and remain user-actionable.
- **[P2-5] ✅ OAuth scope breadth** (`gmailAuth.ts`): narrowed `CALENDAR_SCOPES` to just `calendar.events` (the app only does event CRUD on the primary calendar). Dropped the unused `calendar`, `calendar.readonly`, and `calendar.calendarlist.readonly` scopes. Gmail stays `gmail.send`. Existing broader grants are unaffected; new consent requests less.
- **[P2-6] 🟡 Rules can't validate list elements past index 0** (`isOptViewerEmails`, rules:59): client sanitizes correctly, so only an owner bypassing the client on their own data is affected. Low severity; document.
- **[P2-7] 🟡 Prompt-injection surface** (`server.ts` AI prompts): tenant-controlled fields are stringified into Gemini prompts. Human-in-the-loop review is the current control — keep it; never auto-send AI output unreviewed.

---

## Verification snapshot (this branch)
- `bun run check` → `tsc --noEmit` clean; **107/107** unit tests pass (96 prior + 11 new in `apiGuards.test.ts`).
- Server boots; unauthenticated + bogus-token calls to sms/smtp/ai/status → **401**; security headers present on responses.

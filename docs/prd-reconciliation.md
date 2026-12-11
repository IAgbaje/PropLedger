# PropLedger — PRD Reconciliation (v1.1 → as-built)

_Prepared: 2026-12-11 · Source of truth: `public/assets/aistudio/Rental_Management_System_PRD_v1.1_…md`_

## Why this exists
The implementation has moved ahead of PRD v1.1 in ways that change the **security and trust model**. Per the product's own "single source of truth" goal, the PRD must describe the as-built system so the security spec and QA scenarios have an authoritative baseline. This doc lists each divergence and the decision needed. It is not a redesign — it records reality and flags what to confirm.

## Divergence register

| # | PRD v1.1 says | As built | Impact | Proposed resolution |
|---|---|---|---|---|
| D1 | "The Property Manager is the only authenticated user in the MVP." Multi-owner is **out of scope**. | Per-UID multi-workspace: every authenticated Google user gets their own isolated `workspaces/{uid}` (`firestore.rules`, `firestoreLedger.ts`). | The platform is already multi-tenant. Isolation is enforced by rules (strong), but the PRD/security spec describe a single-tenant world. | Update PRD §1.3/§3 to "multi-workspace, single-owner-per-workspace." Document tenant-isolation guarantees explicitly. |
| D2 | Secondary stakeholders (tenant, lawyer, other PMs) "do not have access to the application." No viewer logins. | Email-allowlisted **read-only viewers** exist (`viewerAccess.ts`, `viewerTenants`, `viewerEmails`), with a redacted PII projection. | A whole access tier exists with no spec. Its trust model (what a viewer sees, how revocation works, durability) is undocumented. | Add a PRD section: viewer tier, data a viewer can/can't see, invite + revocation flow, and the guarantee level (see security [P1-4]). |
| D3 | PII isolation covers owner/admin only (`security_spec.md` §1.3). | Viewers read `viewerTenants` (name/alias/late-cycles only — **no phone/email**), never `tenants`. | Good design, but the spec's "Dirty Dozen" doesn't cover viewer paths. | Extend `security_spec.md` with viewer-path adversarial cases (viewer reading `/tenants`, stale `viewerEmails`, revoked-viewer `list`). |
| D4 | Integrations described generically (one-way SMS/email). | Concrete stack: BulkSMSLive (Nigeria, DND-forced), server SMTP relay, Gmail OAuth send, Google Calendar sync, server-side Gemini drafting/suggestions. | Each is a credential-bearing surface. Now gated by Firebase ID-token auth + rate limits + SMS daily cap (this branch). | Add an "Integrations & secrets" PRD section naming each provider, its credential, and its auth/quota controls. |
| D5 | "Single administrator login, activity history and audit trail." | Bootstrapped admin is hardcoded to `theibraheemagbaje@gmail.com` across rules + code. | Fine for one deployment; blocks reuse and is brittle if the email changes. | Decide: keep single-tenant-per-deploy (document it) or move admin designation to config/custom-claims. |
| D6 | Reference-date / clock behaviour unspecified. | SLA/overdue/quiet-hours computed from a user-set `referenceDate` + hardcoded `T12:58:00Z` (`RentalStore.tsx:803`). | Operator-facing times are TZ-naive vs. WAT. Affects SLA and quiet-hours accuracy. | Confirm intended clock semantics in PRD; implement TZ-aware (security [P2-2]). |
| D7 | Success metrics defined but "baselines to be captured." | No telemetry/metrics instrumentation found. | The metrics in PRD §2.2 aren't measurable as-built. | Decide which metrics to instrument (receipt-SLA %, reminder processing, collection rate) and where they surface — ties into the Overview redesign. |

## Open decisions to confirm (carried from PRD §3, still unresolved)
1. Grace period before an obligation is "overdue."
2. Post-due reminder/escalation schedule and cadence.
3. Repeated-late / chronic-delinquency criteria (code has defaults in `SystemSettings`; confirm policy).
4. Receipt-issuance SLA and escalation recipient.
5. Default allocation order for unspecified payments.
6. Security-levy treatment for commission and reporting.

## Recommended next step
Issue **PRD v1.2** incorporating D1–D7 and resolving the six open decisions, then update `security_spec.md` to add the viewer-path adversarial cases (D3). This makes the viewer sharing feature — the biggest unspecified surface — testable against an authoritative spec.

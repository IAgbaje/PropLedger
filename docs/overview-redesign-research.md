# PropLedger — Overview Redesign: UX Research & Scope

_Prepared: 2026-12-11 · Lens: product UX research + hands-on design · Market: Nigeria (Lagos-weighted)_
_Goal: make the Overview a **decision surface**, not a report — role-aware for Admin, Tenant, Other Property Manager, and Lawyer._

---

## 0. Method & honesty note
Grounded in (a) the current implementation (`DashboardView.tsx`, `ViewerDashboardView.tsx`, `viewerSummary.ts`, `rentalEngine.ts`) and (b) Nigerian-market sources on tenancy law, rent recovery and property-management practice (cited in §8). Most market sources are practitioner commentary and academic studies, not statute; load-bearing legal figures (notice periods, fee caps) should be confirmed against the current Lagos Tenancy Law text and the pending 2025 bill before they drive any automated logic. Persona jobs-to-be-done are design judgment informed by those sources.

---

## 1. Diagnosis of today's Overview

**Admin (`DashboardView`)** is information-rich but **kitchen-sink**: ~12 stacked sections (collection rate, expected/collected, receipts queue, top debtors, monthly collection, outstanding-by-tenant, shops-vs-apartments, tenants-in-arrears, due/renewal timeline, ageing buckets, action & escalation queue, full obligations ledger). It answers "what is the state of everything?" well, but not **"what must I do in the next hour, and who do I chase first?"** The decision lives several scrolls down (the Action & Escalation Queue at ~line 1269).

**Viewer (`ViewerDashboardView`)** is a **single experience for all external parties**. Two problems:
1. **No role differentiation** — a lawyer, a co-manager and (if ever invited) a tenant see the same thing.
2. **Portfolio-wide exposure** — the viewer projection (`viewerSummary.ts`) returns *every* unit, *every* tenant's arrears, and *all* receipts. That's correct for a co-manager, but it means **any authorized viewer can see every tenant's debts**. If a tenant is ever given a view (which this request introduces), that is a privacy breach and a data-protection exposure (NDPA). Tenant views require **row-level scoping to their own unit** — a design *and* rules change, not just a layout change.

**Retain:** the existing Apple-HIG-inspired design language (`hig-large-title`/`hig-headline`/`hig-caption`, CSS tokens `--ink-*`, `--accent`, `--bg-canvas`), ₦ formatting, light/dark theming, and the computed-from-ledger discipline (never summary figures). This redesign changes *composition and prioritization*, not the visual system.

---

## 2. Design principle: "Decision-first" Overview
Every role's Overview opens with the same three-layer structure, tuned to that role:

1. **Financial & portfolio anchor (above the fold):** the 4 primary KPI cards establish portfolio standing (`Expected`, `Collected`, `Outstanding`, `Payables / Receipts`) immediately under the page header.
2. **Focus & Priority Actions band (compact, dismissible):** 4 evenly distributed signal tiles + top-ranked *Do-next* items (3 visible by default, expandable, and dismissible/restorable anytime). Answers "what needs me now?" without burying portfolio health.
3. **Diagnostic & reference layer:** charts, multi-year watchlists, and full ledgers/tables for drill-down.

### 2.1 Refinement Decision Log (2026-12-11 — Priority Actions UX Critique & Revision)
**Why the first pass looked off in live review:**
1. **Visual hierarchy inversion:** Placing a tall 6-row action queue *above* the 4 Primary Financial KPI cards pushed core portfolio metrics (`Expected Annual Rent`, `Rent Collected`, `Outstanding Balance`) below the fold and broke the balanced 4-column desktop grid.
2. **Cramped summary chips & empty horizontal void:** Four small inline chips aligned left left ~60% of the card header row empty on desktop.
3. **Robotic row copy & repetitive blue button wall:** Prefixing titles with `"Chase ₦178,000 · Unit — Name"` mixed action verbs, currency, unit codes, and tenant names into one string, while 6 solid accent-blue `Message ↗` buttons stacked vertically created visual fatigue and obscured urgency differences.
4. **No user control to close:** Users who already know their priorities or want a clean financial overview could not dismiss the panel.

**Decisions made (Apple HIG + Microsoft Fluent 2 rationale):**
1. **Anchor with the 4-KPI Bento Grid first:** Primary financial metrics sit immediately beneath the Overview header so the eye lands on portfolio health first; **Priority Actions** moves directly beneath the KPI grid as a compact, scannable focus card (matching on both Admin `DashboardView` and Co-Manager `ViewerDashboardView`).
2. **Even 4-column signal grid:** Replaced the cramped inline chips with a full-width responsive 4-column grid (`grid-cols-2 lg:grid-cols-4`) matching the KPI grid cadence above it.
3. **Structured scannable rows & restrained CTAs:** Separated semantic category tag (`Overdue`, `Broken Promise`, `Receipt SLA`, `Renewal ≤30d`), tenant name + unit code, contextual reason, right-aligned tabular `₦` amount, and calm secondary outline action buttons. Capped initial view at **3 items** with an inline `"Show all N"` toggle to avoid scrolling bloat.
4. **Always dismissible & restorable (`Dismiss` / `Show priority actions`):** Added an explicit `Dismiss` action on the card persisted per-surface in `localStorage`, plus a discreet restore control in the Overview header so managers can hide or reopen Priority Actions anytime.
5. **Stakeholder Directory Parity (Settings & Audit):** Alongside Overview polish, added full inline/modal editing for existing stakeholder contacts (Name, Role across all 4 `StakeholderRole` options, Phone/Email channels, routing preferences, Primary Receipt Issuer / Backup flags, and safe removal with audit trail logging).

This keeps all current richness while restoring calm above-the-fold scannability and operator control.

---

## 3. Persona research & proposed Overviews

### 3.1 Admin / Property Manager (owner) — "Who do I chase, and is money on track?"
**JTBD:** maximise collection, act on debtors before arrears age, keep receipts issued, don't miss renewals. In Nigeria: annual rent paid upfront, so a single late renewal is a large cash event; service charge/levy tracked separately from rent; poor documentation is the top fraud/arrears risk (§8).

**Decision band (KEEP but promote to top):**
- Collection rate + **Expected vs Collected (this cycle)** with ₦ gap — *keep, already computed*.
- **Overdue ₦ and # tenants overdue** (not just "in arrears") — the chaseable number.
- **Receipts breaching SLA now** — *keep, promote* (receipt SLA is a core PRD goal).
- **Renewals due ≤ 90d and the ₦ they represent** — upcoming cash, not just a timeline.
- **Do-next queue:** reuse the existing Action & Escalation Queue logic, **moved to the top**, ranked by ₦-at-risk × days-overdue, each row with Message/Record-payment/Promise actions.

**Diagnostic layer (KEEP):** Arrears Ageing Buckets, Outstanding-by-tenant, Monthly collection trend.
**Reference (DEMOTE, collapse):** full Rental Obligations Ledger, Shops-vs-Apartments contribution.
**ADD (low cost):** "₦ collected vs same point last cycle" and a **broken-promises** count (commitments breached) — both derivable from existing engine (`evaluateCommitmentStatus`).

### 3.2 Tenant (new, scoped view) — "Am I clear, what do I owe, and is my receipt issued?"
**JTBD:** confirm their own standing, see what/when to pay next, get proof (receipt) they paid. Nigerian renters are acutely sensitive to (a) opaque charges beyond rent (agency/legal/service charge) and (b) not getting a receipt after paying cash/transfer. Trust is the product here.

**Decition band (per THIS tenant only — requires scoping, see §5):**
- **My standing:** Settled / Owing / Overdue + total ₦ owed (rent vs levy vs other, itemised — transparency defuses the "hidden charges" grievance).
- **Next rent due:** date + amount + days remaining; show the agreed cycle so there's no dispute.
- **My latest receipt status:** Issued / Pending (ties to the receipt-issuance promise).
- **My payment history (my unit only).**
**Explicitly NOT shown:** any other tenant, portfolio totals, other units. This is the privacy boundary.
**ADD:** a read-only, printable **"statement of account"** for the tenant's own unit — high-trust artifact in a cash market.

### 3.3 Other Property Manager (co-manager / handover) — "Can I run this portfolio today?"
**JTBD:** a delegate or incoming manager needs the operational picture without owner edit rights. This is closest to today's viewer dashboard.
**Decision band:** portfolio collection rate, overdue ₦ + count, receipts breaching SLA, renewals ≤ 90d — the Admin band **minus edit actions** and minus owner-only financial internals (commissions, expenses P&L).
**KEEP:** today's viewer units table, arrears table, receipts table (these are well-scoped already).
**Design nuance:** make read-only obvious (badge + disabled affordances) so a co-manager doesn't think an action failed.

### 3.4 Lawyer (responsible for a property) — "Which matters are ready to escalate, and what am I owed?"
**JTBD (most distinct):** a Nigerian property lawyer cares about **recovery readiness and their commission**, not collection-rate charts. Their questions:
- Which arrears are **ripe for legal action**? In Lagos, a yearly tenancy (this app's default cycle) needs **6 months' notice to quit**, then a **7-day notice of intention to apply to court** before filing (§8). So the lawyer needs: arrears amount, **months overdue**, whether a quit notice has been served and **when it expires**, and the next legal step.
- **What commission have I accrued / been paid?** The app already models this (`lawyerCommissionRatePercent`, commissions & payouts). Surface it.

**Decision band:**
- **Matters ready to escalate:** count + ₦, defined as overdue past a configurable legal threshold.
- **Notice pipeline:** # at "quit notice due", "notice served — in notice period", "notice expired — ready for 7-day", "ready to file". *(Needs a lightweight legal-status field — see §5.)*
- **My commission:** accrued (on recovered rent) vs paid out, with a short ledger.
- **Do-next:** ranked list of tenants by escalation-readiness with the recommended next legal step and dates.
**Reference:** per-matter arrears detail (unit, tenant display name, ₦, oldest overdue date).
**Note:** confirm whether the lawyer should see the whole portfolio or only assigned matters — default to assigned-only for data minimisation.

---

## 4. Cross-cutting improvements (all roles)
- **Mobile-first decision band.** Nigerian PMs operate from the phone at the property on mobile data — the band must be legible and actionable on a small screen with the app offline-tolerant.
- **One ₦ convention, everywhere** (₦ + thousands separators) — already the house style; keep it in every new tile.
- **Empty/first-run states** that teach ("No overdue tenants — you're current") rather than blank cards.
- **Accessibility:** the current table-heavy layout needs semantic headers, `aria-sort`, and sufficient contrast on status chips (WCAG AA) — cheap to add while rebuilding.
- **Time honesty:** fix the frozen/TZ-naive clock (`RentalStore.tsx:803`) before SLA/notice countdowns drive a legal view — a wrong "notice expired" date is a real-world liability.

---

## 5. Data-model & security gaps this unlocks (scope dependencies)

| Need | Why | Change |
|---|---|---|
| **Viewer role tagging** | Differentiate tenant / co-manager / lawyer; today all viewers are one list (`viewerEmails`). | Replace/extend `viewerEmails: string[]` with `viewers: { email, role, scopeTenantId? }[]`. Update `firestore.rules` viewer functions + `firestoreSync` projection. |
| **Tenant row-level scoping** | A tenant must see **only their own** unit/obligations/receipts — current projection is portfolio-wide (privacy/NDPA). | Scoped projection + rules that gate a tenant viewer to `scopeTenantId`. New `viewer*` projections per tenant, or query-time filter enforced in rules. **Blocks 3.2.** |
| **Legal/notice status** | Lawyer notice pipeline (quit-notice served/expiry, 7-day, filed). | Small `legalStatus`/`recoveryStage` + dates on obligation or a new `matters` subcollection. **Blocks the 3.4 notice band**; commission band works today. |
| **Tenant ↔ account identity** | Map a login email to a tenant for 3.2. | Tenant `email` already captured; add verified mapping + invite flow. |

---

## 6. Phasing & scope (reversible-first)

**Phase 1 — recompose what exists (no data model change, low risk):**
- Admin "decision band" (promote Action Queue, add overdue-₦/count, SLA breaches, renewals-₦). Reuses existing engine selectors.
- Co-manager Overview = current viewer dashboard + decision band + clear read-only affordances.
- Lawyer commission band (data already exists).
- Fix clock/TZ before any countdown logic.

**Phase 2 — role-aware viewers (model change, medium risk):**
- Viewer role tagging + rules update; split ViewerDashboard into role components behind the role.
- Lawyer notice pipeline (add `recoveryStage` + dates).

**Phase 3 — tenant self-service (highest sensitivity):**
- Tenant row-level scoping (rules + projection), tenant invite/identity, printable statement of account. Treat as a security project (rules + emulator tests) given the exposure boundary. This is also a **PRD scope change** (tenants are currently "no login") — confirm before building.

---

## 7. Open decisions for you
1. **Is a tenant *login/view* actually in scope now?** It contradicts PRD v1.1 (tenants are notification-only) and carries the biggest privacy surface. If yes → Phase 3 with scoped rules; if no → drop 3.2 and keep tenants on SMS/email.
2. **Lawyer visibility:** whole portfolio or assigned matters only? (Recommend assigned-only.)
3. **Legal thresholds:** what "months overdue" marks a matter ready to escalate — and do we encode Lagos's 6-month/7-day defaults, with per-tenancy overrides? (Statute-sensitive — confirm current law.)
4. **Co-manager edit rights:** stay strictly read-only, or a limited "record payment" grant? Affects rules.

## 8. Sources
Tenancy / notice / recovery:
- [Procedure, challenges and implications of recovery of premises in Lagos — BusinessDay](https://businessday.ng/news/legal-business/article/procedure-challenges-and-implications-of-recovery-of-premise-practice-in-lagos-state/)
- [How to evict a tenant in Lagos — LawPadi](https://lawpadi.com/evict-tenant-lagos/)
- [Yearly tenancy terminated by ~6 months' notice — Vanguard](https://www.vanguardngr.com/2011/02/yearly-tenancy-is-terminated-by-182-days-notice/amp/)
- [How to recover residential premises in Lagos — Nigeria Property Centre](https://nigeriapropertycentre.com/blog/renting-letting/how-to-recover-residential-premises-from-a-tenant-in-lagos-state-nigeria)

Fees / commission:
- [Lagos caps commission at 5% in new tenancy bill — AllAfrica](https://allafrica.com/stories/202602110597.html)
- [Agency fee / legal fee — Nigeria Property Centre glossary](https://nigeriapropertycentre.com/glossary/agency-fee)
- [Lagos tenants pay double as agents defy 10% rule — Nairametrics](https://nairametrics.com/2025/10/17/lagos-tenants-pay-double-rent-cost-as-agents-defy-10-rule/)

Property-management practice / rent recovery:
- [Effectiveness of rent recovery strategies, Ibadan — Emerald (Property Management)](https://www.emerald.com/insight/content/doi/10.1108/PM-04-2021-0026/full/html)
- [Property management agreement template (client account, separate receipting) — Captain Legal](https://www.captain.legal/ng/real-estate/property-management-agreement-nigeria-template/)
- [How property management affects property value — BusinessDay](https://businessday.ng/analysis/article/how-property-management-affects-property-value/)

_Legal figures above are from commentary/secondary sources; confirm against Lagos Tenancy Law No. 14 of 2011 (and the pending 2025 bill) before encoding them in product logic._

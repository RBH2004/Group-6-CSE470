# Member 2 Study Guide: Trust, Verification, Moderation, Compliance & Governance

> **Team Equal 4-Part Division (28 Features Total = 7 Features per Member)**
> - **Member 1 (7):** C1, C2, P2, B2, B3, B5, P9
> - **Member 2 (7):** C4, C5, P4, P6, P8, B1, B4
> - **Member 3 (7):** C3, B7, B8, B9, P1, P3, P5
> - **Member 4 (7):** C6, C7, C8, C9, B6, B10, P7

---

## Assigned Features (7 of 28)

1. **C4 – Price Submission with Evidence & Anti-Spam Guards** (`feature-C4-price-submission/`)
   - Accepts multipart submissions with 1–3 evidence files (JPEG, PNG, WEBP, PDF, <= 5 MB each), checking magic bytes via `EvidenceStorageService`.
   - Enforces observation date freshness (<= 14 days online, <= 30 days in store), a **24-hour duplicate guard** (`409 Conflict`), and a **+-60% median sanity check** (`maxPercentDeltaForFlag = 0.6`) that routes extreme outliers straight to `UnderReview`.
2. **C5 – Community Verification & Trust-Weighted Voting** (`feature-C5-community-verification/`)
   - Logged-in users vote `confirm` or `dispute` once per submission (unique index; self-voting blocked; `Pending` only).
   - Confirm votes accumulate weight equal to the voter's stored trust score; confirm score >= `3.0` marks the submission `Verified`, updates the listing price, and logs a `PriceObservation`. Two disputes (`disputesForModeration = 2`) escalate to `UnderReview`.
3. **P4 – Contributor & Source Trust Scoring** (`feature-P4-trust-reputation/`)
   - New accounts start at `1.0` (`+0.2` verified, `-0.3` rejected, `+0.3` restored on successful appeal, `-0.5` confirmed manipulation), clamped to `[0.2, 3.0]`.
   - Maps scores to levels (`Restricted`, `Newcomer`, `Contributor`, `Trusted`, `Guardian`), awards contributor badges, and calculates store reliability `(confirmed + 1) / (confirmed + unconfirmed + 2)`.
4. **P6 – Moderation & Dispute / Appeal Console** (`feature-P6-moderation-appeals/`)
   - Unifies flagged prices, disputed verifications, anomaly flags, unclear matches, reported reviews, and escalated concerns into one severity-and-age sorted queue.
   - Every decision requires a written note (>= 5 chars) and records a `ModerationAction` + audit entry. Affected users can appeal within `14` days; a **different** moderator must decide the appeal (`403` for same moderator).
5. **P8 – Price Provenance & Hash-Chained Audit Trail** (`feature-P8-provenance-audit-trail/`)
   - `ProvenanceService` provides the full "Why verified?" trail for any observation or listing (anonymized submitter level, weighted votes, moderator actions, store reliability, and audit entries).
   - `AuditService` and `AuditLogSubscriber` enforce an append-only, SHA-256 hash-chained `audit_logs` table where updates/deletes throw at the entity/subscriber level and tampering is detected by `GET /api/audit/verify`.
6. **B1 – Brand Verification & Team Workspace** (`feature-B1-brand-verification-workspace/`)
   - Brands apply with official domain, work email on that domain, and trade licence file (`Submitted` -> `Approved` / `Rejected` with mandatory reason).
   - `BrandGuard` verifies brand status and user role from the DB on every request; Brand Admins can invite `brand_analyst` teammates (72-hour invite expiry) while `@BrandAdminOnly()` restricts write routes.
7. **B4 – MAP / Price Compliance Monitoring** (`feature-B4-map-compliance/`)
   - Brand Admins define Minimum Advertised Price (MAP) and/or MSRP rules per variant.
   - An hourly cron job (plus manual scan & feed upload checks) flags verified **seller** prices below MAP (`New` -> `Acknowledged` -> `Resolved`), deduplicating open violations and notifying the brand team.

---

## Subfolders & Files in `member-2-trust-and-verification/`

- `feature-C4-price-submission/` — `submission.controller.ts`, `submission.service.ts`, `submission.service.spec.ts`, `submission.module.ts`, `outcome.module.ts`, `submission-outcome.service.ts`, `evidence-storage.service.ts`, `submission.view.ts`, `create-submission.dto.ts`, `rules.config.ts`, `SubmitPricePage.tsx`
- `feature-C5-community-verification/` — `verification.controller.ts`, `verification.service.ts`, `verification.module.ts`, `vote.dto.ts`, `community-rules.ts`, `community-rules.spec.ts`, `community.entities.ts`, `VerifyPage.tsx`
- `feature-P4-trust-reputation/` — `reputation.controller.ts`, `reputation.service.ts`, `reputation.module.ts`, `trust.service.ts`, `trust.service.spec.ts`, `trust-levels.ts`, `ReputationPage.tsx`
- `feature-P6-moderation-appeals/` — `moderation.controller.ts`, `moderation.service.ts`, `appeal.service.ts`, `moderation.module.ts`, `moderation.dto.ts`, `ModerationPage.tsx`, `MyDecisionsPage.tsx`
- `feature-P8-provenance-audit-trail/` — `provenance.controller.ts`, `provenance.service.ts`, `provenance.module.ts`, `audit.controller.ts`, `audit.service.ts`, `audit.subscriber.ts`, `audit.module.ts`, `audit.dto.ts`, `audit-chain.ts`, `governance.entities.ts`, `AuditLogPage.tsx`
- `feature-B1-brand-verification-workspace/` — `brand-account.controller.ts`, `brand-application.service.ts`, `brand-team.service.ts`, `brand-account.module.ts`, `brand-account.dto.ts`, `brand.guard.ts`, `brand-context.ts`, `plan.service.ts`, `brand-access.module.ts`, `brand-rules.ts`, `BrandAccountPage.tsx`, `BrandApprovalsPage.tsx`, `WorkspacePage.tsx`
- `feature-B4-map-compliance/` — `compliance.controller.ts`, `compliance.service.ts`, `compliance.module.ts`, `compliance.dto.ts`, `map-rules.ts`, `CompliancePage.tsx`

---

## API Routes Owned

- **C4 (`SubmissionController`):** `/api/submissions`
- **C5 (`VerificationController`):** `GET /api/verification`, `POST /api/verification/:id/vote`
- **P4 (`ReputationController`):** `/api/reputation/*`
- **P6 (`ModerationController`):** `/api/moderation/*`, `/api/my-decisions/*`
- **P8 (`ProvenanceController`, `AuditController`):** `/api/observations/:id/provenance`, `/api/listings/:id/provenance`, `/api/audit/*`
- **B1 (`BrandAccountController`):** `/api/brand-applications/*`, `/api/admin/brand-applications/*`, `/api/brand/workspace/*`
- **B4 (`ComplianceController`):** `/api/brand/compliance/*`

---

## Top 7 Viva Questions & Answers

1. **C4 — How do you validate uploaded receipt/photo evidence safely?**
   - `EvidenceStorageService` verifies the file's actual magic bytes rather than trusting the client MIME header, restricts types to JPEG/PNG/WEBP/PDF under 5 MB (max 3 files), and saves them with randomized filenames.
2. **C5 — How does trust-weighted verification work?**
   - Each voter's `confirm` vote adds their current trust score (`0.2` to `3.0`). Once total confirm weight reaches `3.0`, the submission transitions to `Verified`; if `dispute` votes reach `2`, it moves to `UnderReview` for moderators.
3. **P4 — What is the trust update formula and how are levels assigned?**
   - `clamp(current + delta, 0.2, 3.0)` with `+0.2` on verified submission, `-0.3` on rejection, `+0.3` restored on overturned appeal, and `-0.5` for manipulation. Levels go from `Restricted` (< 0.6) up to `Guardian` (>= 2.6).
4. **P6 — How are appeals kept fair?**
   - Appeals must be filed within `14` days of a `ModerationAction`, and `AppealService` rejects (`403`) any attempt by the original moderator to decide their own appeal. Overturning restores the record and reverses the `-0.3` trust penalty.
5. **P8 — How does BrandTruth detect direct SQL tampering on the audit log?**
   - Each `AuditLog` row computes and stores the SHA-256 hash chaining from the previous row's hash (`audit-chain.ts`), and `AuditLogSubscriber` blocks updates/deletes in TypeORM. `GET /api/audit/verify` recomputes the entire chain.
6. **B1 — Why does `BrandGuard` query the database on every request instead of trusting session state?**
   - So newly approved brands gain access immediately and revoked `brand_analyst` accounts lose access immediately without waiting for session expiry.
7. **B4 — How does MAP monitoring avoid noise from a brand's own feed or repeat alerts?**
   - `ComplianceService` inspects only verified third-party seller prices (never `Brand-declared` prices) and ensures at most one open violation exists per listing and rule.

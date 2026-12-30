# Phase 6 Plan: Tokenized Payment Proof, Job Recovery, Staging E2E, Dry-Run Audit & CI

**Rules:**
- Wait for explicit approval before editing code or pushing to GitHub.
- Never push to GitHub without explicit approval.
- Never print secrets, `.env` values, or personal data.
- Report each item `1..5` as **PASS**, **FAIL**, or **NOT TESTED** with exact command/HTTP evidence.

---

## 1. Random, Expiring, Hashed Registration Token for UTR Ownership
- **Schema (`src/lib/models/Registration.ts`):**
  - Add `paymentTokenHash: { type: String, select: false }` and `paymentTokenExpiresAt: { type: Date }`.
- **Token Issuance (`POST /api/registration/save`):**
  - Generate a cryptographically random 32-byte token (`crypto.randomBytes(32).toString('hex')`).
  - Store `SHA-256(token)` in `paymentTokenHash` with a 30-minute expiry (`paymentTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000)`).
  - Return the raw `paymentToken` **once** in the `POST /api/registration/save` response (`data.paymentToken`, never persisted in plaintext and never returned in `GET /api/admin/registrations` or `GET /api/sheets`).
- **Verification (`POST /api/payment/verify`):**
  - Replace email-only check with `paymentToken` (Zod required string) hashed via `SHA-256` and compared with `crypto.timingSafeEqual` against `Registration.paymentTokenHash`.
  - Reject:
    - Missing token -> `400`
    - Wrong/tampered token -> `403`
    - Expired token (`paymentTokenExpiresAt < now`) -> `403`
    - Already completed / duplicate UTR -> `409`
  - Clear/consume `paymentTokenHash` once `pending_verification` is recorded (single-use).
- **Tests (`tests/security.test.mjs`):**
  - Add automated tests for missing token (`400`), wrong token (`403`), expired token (`403`), and valid token (`200`).

## 2. Triggering & Testing `recoverPendingJobs()` Without Duplicates
- **Trigger Point:**
  - Expose an admin-only endpoint `POST /api/admin/jobs/recover` (protected by `verifyAdminAuth()`) that calls `recoverPendingJobs()`, AND optionally invoke `recoverPendingJobs(5)` opportunistically (throttled) or via Vercel Cron (`GET /api/cron/recover-jobs` secured by `CRON_SECRET` bearer header) — keeping it simple and explicit.
- **Idempotency / No-Duplicate Guarantee:**
  - In `BackgroundJob` (`src/lib/models/BackgroundJob.ts`), add an atomic claim step in `recoverPendingJobs()` using `findOneAndUpdate({ jobId, status: { $in: ['pending', 'failed'] }, lockedAt: { $eq: null } }, { $set: { lockedAt: new Date() } })` (with stale-lock timeout) so concurrent triggers cannot run the same job twice.
  - On `SHEETS_SYNC` and `CONFIRMATION_EMAIL`, check `Registration` / `BackgroundJob` status (or pass `jobId` as idempotency key) so a crashed-after-send or retried job does not send duplicate emails or append duplicate Google Sheet rows.
- **Tests:**
  - Simulate a crashed `pending` `BackgroundJob` in `mongodb-memory-server` with mocked transport/webhook spy, run `recoverPendingJobs()` twice concurrently/sequentially, and assert `status === 'completed'` and exactly **1** email/Sheet call.

## 3. End-to-End Staging Database Verification (Requires Updated Atlas URI)
- Once you update the Atlas URI (and provide/confirm a separate staging DB name, e.g. `techkurukshetra_staging`), run an end-to-end verification script against staging covering:
  - Registration creation (`POST /api/registration/save`) + DB persistence.
  - Payment UTR submission (`POST /api/payment/verify` with `paymentToken`) + duplicate UTR `409`.
  - Admin login (`POST /api/admin/login`) + session cookie access to `/api/sheets` & `/api/admin/registrations`.
  - Rate limit `429` + `Retry-After` on staging `RateLimit` TTL collection.

## 4. Read-Only Count for HTML Entities & `techaura26` URLs
- Once Atlas URI is reachable, run a **read-only** `countDocuments()` query across `events`, `sponsors`, `announcements`, `team_members`, `registrations`, `contacts`, `feedbacks` for:
  - Fields matching `/&#x2F;|&amp;|&lt;|&gt;|&quot;|&#x27;/`
  - Fields matching `/techaura26/i`
- Print **counts only** (zero PII, zero mutations).

## 5. Green GitHub Actions CI Run
- Commit only clean, non-secret files (never `.env` or `docs/security-risks.md`).
- **Wait for your explicit approval before running `git push`**, then verify the GitHub Actions `CI` workflow run (`typecheck`, `lint`, `test`, `build`) finishes green.


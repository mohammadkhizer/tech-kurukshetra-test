# Phase 7 Plan: Admin Payment Recovery, Cron Schedule & Crash-After-Send Verification

**Scope:** Strictly limited to the 3 requested items. No other features.

---

## 1. Admin-Only Payment Token Reissue & UTR Correction + Audit Log
- **Audit Log Model (`src/lib/models/AdminAuditLog.ts`):**
  - Fields: `action` (`'reissue_token' | 'correct_utr'`), `orderId`, `actor` (admin username from session cookie or `'admin'`), `reason`, `meta` (non-PII summary: e.g. previous/new `paymentStatus`, masked UTR `****1234`), `createdAt`.
  - Never stores plaintext `paymentToken` or full PII.
- **Admin Endpoint (`POST /api/admin/registrations/[id]/payment`):**
  - Enforces `verifyAdminAuth()` inside the handler (`401` if unauthenticated) and Zod validation:
    - `action: 'reissue_token'` -> generates a fresh 32-byte random `paymentToken`, stores `SHA-256(token)` + 30-min expiry on `Registration`, writes `AdminAuditLog`, returns `{ success: true, paymentToken }` once.
    - `action: 'correct_utr'` -> validates 12-digit `utrNumber`, rejects duplicate UTRs across other registrations (`409`), updates `Registration.utrNumber` and optional `paymentStatus` (`pending_verification | completed | rejected`), writes `AdminAuditLog`.
- **Tests (`tests/security.test.mjs`):**
  - Anonymous `401` on `POST /api/admin/registrations/[id]/payment`.
  - Admin reissues expired/lost token -> old token rejected (`403`), new token succeeds (`200`), audit log row created.
  - Admin corrects UTR -> `Registration.utrNumber` updated, duplicate UTR rejected (`409`), audit log row created.

## 2. Scheduling & Authentication for `/api/cron/recover-jobs`
- **Scheduler (`vercel.json`):**
  - Configure Vercel Cron (`"crons": [{ "path": "/api/cron/recover-jobs", "schedule": "*/5 * * * *" }]`).
- **Authentication (`src/app/api/cron/recover-jobs/route.ts`):**
  - Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is set in project env vars.
  - Use `crypto.timingSafeEqual` for the `CRON_SECRET` bearer check (`401` if missing or mismatched).
  - Add `CRON_SECRET` placeholder to `.env.example`.

## 3. Crash-After-Send / Before-Completion Test & Honest Duplicate Risk
- **Test (`tests/security.test.mjs`):**
  - Simulate a job that already sent 1 external webhook request (`spyHits === 1`), then crashed *before* `BackgroundJob` was marked `status: 'completed'` (still `pending` in MongoDB).
  - Trigger `GET /api/cron/recover-jobs` with `Authorization: Bearer <CRON_SECRET>`.
  - Measure exact `spyHits` and verify `BackgroundJob.status === 'completed'`.
  - Report the duplicate risk honestly: because MongoDB and external HTTP (SMTP / Google Apps Script) do not share a two-phase commit, a crash between external `200` and MongoDB `status = 'completed'` results in **at-least-once delivery** (2nd external call carrying the same `'JOB ID'` so Google Apps Script can deduplicate).

**Waiting for your approval to implement Phase 7.**


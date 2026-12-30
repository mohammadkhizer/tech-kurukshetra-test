# Phase 5: Independent Verification & Gap Analysis Plan

**Note on Skills:** Neither `quality-gate` nor `gap-analysis` skill files exist in `~/.gemini/config/skills/` or `.agents/skills/`. This plan applies an explicit **Quality Gate** (deterministic PASS / FAIL / NOT TESTED criteria from live code and command output, ignoring `docs/report.md`) and **Gap Analysis** (code-to-requirement diff for items 1–9).

**Safety Rules:**
- Use a **separate test database** (e.g. local `mongodb://127.0.0.1:27017/tk_test` or a dedicated `mongodb-memory-server` / test DB URI) — **never** production data.
- Never print secrets, `.env` values, or personal data (names, emails, phones, UTRs).
- Do not modify stored production records without explicit approval.

---

## Pre-Identified Gaps (From Source Inspection, Before Running Tests)
1. **Item 4 (`paymentStatus` tampering):** `src/app/api/registration/save/route.ts` reads `paymentStatus` from `RegistrationSaveSchema` (`parsed.data`), allowing a client to submit `paymentStatus: "completed"` directly. `POST /api/payment/verify` also accepts any `registrationId` without ownership proof (e.g. matching email/phone or server-generated payment token).
2. **Item 5 (Email HTML escaping & Sheets formula injection):** `src/lib/email-service.ts` and `src/lib/queue-processor.ts` (`syncToGoogleSheets`) need inspection/hardening against unescaped HTML interpolation (especially since `sanitizer.ts` no longer HTML-encodes on input) and spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
3. **Item 7 (Bad sponsor image URL):** `src/app/(site)/admin/dashboard/page.tsx` renders sponsor logos with `next/image`; an unconfigured external hostname or malformed URL can still throw a runtime `Invalid src prop` error unless validated/guarded.
4. **Item 8 (Interrupted job recovery):** `src/lib/queue-processor.ts` persists exhausted jobs to `BackgroundJob`, but has no startup/cron/admin recovery runner to replay `pending` or `failed` jobs if a serverless invocation is interrupted mid-flight.
5. **Item 9 (CI):** `.github/workflows/` does not exist.

---

## Execution Plan (9 Verification Steps)

### 1. Diagnose / Fix Test MongoDB Connection
- Diagnose why `cluster0.drjlhcy.mongodb.net` fails (`ENOTFOUND` SRV DNS in this environment: offline sandbox vs DNS resolver vs Atlas IP/URI).
- Configure an isolated **test database** (`MONGODB_TEST_URI`, e.g., local MongoDB or `mongodb-memory-server` for automated tests) without touching production `.env` data.

### 2. Full API Route & Method Audit Matrix
- Enumerate every `route.ts` and every exported HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) across `src/app/api/**`.
- Record for each: `Public | Admin`, `In-handler auth check`, `Rate limit key & window`, and `Live HTTP test result` against the test DB.

### 3. Automated Security & Auth Test Suite
- Add an automated test suite (e.g. `tests/security.test.ts` using Node's built-in `node:test` + `assert`, zero new heavy frameworks) against the isolated test DB covering:
  - Anonymous `401` on protected admin routes (`/api/sheets`, `/api/admin/registrations`, `/api/admin/feedback`, etc.).
  - Forged / tampered `tk_admin_session` cookie `401`.
  - Valid admin login (`POST /api/admin/login`) issuing an HMAC-SHA256 cookie.
  - Legacy SHA-256 admin password login succeeding and transparently upgrading `passwordHash` to `scrypt:` in the test DB.
  - Rate-limit `429` with `Retry-After` header on login, registration/payment, contact/feedback, and public reads.
  - Duplicate `utrNumber` returning `409 Conflict` on `POST /api/payment/verify`.

### 4. Payment Integrity & Ownership Check
- Test `POST /api/registration/save` with `paymentStatus: "completed"` -> verify whether server forces `'pending'` (fix if it accepts client status).
- Test `POST /api/payment/verify` attempting to attach a UTR to another user's `registrationId` -> verify/enforce ownership check (e.g., matching registration email/token) so third parties cannot hijack another registration's UTR.

### 5. Email HTML Escaping & Google Sheets Formula Injection Check
- Inspect `src/lib/email-service.ts` templates and `src/lib/queue-processor.ts` (`syncToGoogleSheets`) + `src/app/api/sheets/route.ts`.
- Test payloads containing `<img src=x onerror=alert(1)>` and `=HYPERLINK(...)` / `+cmd|...` / `@SUM(...)` and verify HTML escaping at email render and formula-prefix neutralization (`'` prefix) for Sheets export.

### 6. Dry-Run DB Audit (Read-Only Counts Only)
- If a read-only connection to the target DB is explicitly provided/approved, run a **count-only** query across `events`, `sponsors`, `announcements`, `team_members`, `registrations`, `contacts`, `feedbacks` for:
  - Records containing HTML entities (`&#x2F;`, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#x27;`).
  - Records containing `techaura26` URLs.
- Print **counts only** (zero PII, zero record dumps). Modify nothing without approval.

### 7. Bad Sponsor Image URL Dashboard Resilience
- Inspect `src/app/(site)/admin/dashboard/page.tsx` sponsor image rendering and test with an unconfigured-host URL (e.g. `https://untrusted-example.invalid/logo.png`) and malformed string; verify/add safe URL/hostname guard + fallback so `next/image` cannot crash `/admin/dashboard`.

### 8. Interrupted Email & Sync Job Recovery Test
- Simulate an interrupted job (a `BackgroundJob` left in `pending` or `failed` state in the test DB) and test recovery execution (e.g., `recoverPendingJobs()` + idempotency/retry limits) without dropping jobs.

### 9. CI Workflow
- Add `.github/workflows/ci.yml` running `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` on push/PR.

---

## Reporting Format (After Approval & Execution)
- Report each item `1..9` as **PASS**, **FAIL**, or **NOT TESTED**, with exact command output.
- Never print secrets or personal data.

**Waiting for your approval to execute Phase 5.**


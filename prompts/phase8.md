# Phase 8 Plan: Launch Readiness (No New Features)

**Note on Skills:** `quality-gate`, `gap-analysis`, and `scope-guard` skill files do not exist in `~/.gemini/config/skills/` or `.agents/skills/`. This plan enforces strict launch-readiness quality gates, gap checks, and scope boundaries (zero new features).

---

## 1. HOSTING (Ask Before Editing `vercel.json`)
- **Current state:** `vercel.json` schedules `/api/cron/recover-jobs` every 5 minutes (`*/5 * * * *`).
- **Issue:** Vercel Hobby rejects sub-daily crons (5-minute cron fails deployment on Hobby and Hobby is restricted to non-commercial use).
- **Action:** Ask user which host and plan is used before changing `vercel.json`.
  - **Recommended fix & trade-off:**
    - If on **Vercel Hobby**: change `vercel.json` cron to daily (or remove `crons` from `vercel.json`) and either trigger `GET /api/cron/recover-jobs` from an external free scheduler (e.g. GitHub Actions `schedule` or cron-job.org with `Authorization: Bearer <CRON_SECRET>`) OR trigger `POST /api/admin/jobs/recover` manually from Admin. Trade-off: external cron keeps 5-minute recovery on Hobby without deployment rejection, at the cost of managing `CRON_SECRET` in the external scheduler.
    - If on **Vercel Pro** (or self-hosted Node/VPS): keep `*/5 * * * *`.

## 2. PREFLIGHT (`scripts/preflight.mjs`)
- Add a non-destructive preflight script (`npm run preflight`) that exits non-zero with clear error names (never printing values) if any required env var is missing or weak:
  - `MONGODB_URI` (present, non-placeholder)
  - `ADMIN_SESSION_SECRET` (present, >= 32 chars, non-placeholder)
  - `CRON_SECRET` (present, >= 16 chars, non-placeholder)
  - `NEXT_PUBLIC_SITE_URL` (valid `https://` URL in production, not `example.com`)
  - Optional warnings (non-fatal unless configured): `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`, `GOOGLE_SCRIPT_URL`.

## 3. SECRETS (Working Tree & Git History Scan)
- Inspect `git status` / tracked files to be committed (ensure `.env`, `docs/security-risks.md`, `.next/`, `node_modules/` are NOT staged/committed).
- Scan Git history (`git log -p` / `git grep`) for any leaked secret patterns (`SMTP_PASS`, `mongodb+srv://`, `ADMIN_SESSION_SECRET`, `qcue`).
- Report **file and commit hash only** — never print secret values, and do **not** rewrite Git history.

## 4. STAGING (Requires Working Atlas URI in `.env`)
- Confirm the `MONGODB_URI` in `.env` points to a **staging** database (not production).
- Using test-only records (and cleaning up or isolating under test IDs), verify end-to-end against staging:
  - Registration (`POST /api/registration/save`)
  - Payment (`POST /api/payment/verify` with `paymentToken` + duplicate UTR `409`)
  - Admin login (`POST /api/admin/login`) + token reissue/UTR correction
  - Rate limits (`429` + `Retry-After`)
  - Job recovery (`GET /api/cron/recover-jobs` / `POST /api/admin/jobs/recover`)

## 5. DUPLICATES (Google Apps Script `JOB ID` Check)
- No `.gs` / Apps Script code exists in this repository (`src/`, `docs/`, `scratch/`).
- Ask user to paste/share the Google Apps Script `doPost(e)` code so we can verify whether it deduplicates on `'JOB ID'` (and if not, provide the exact minimal dedup snippet).

## 6. CI (Branch, Approval, Push, Actions Result)
- List exact files to commit (excluding `.env`, `docs/security-risks.md`, build artifacts).
- **Wait for explicit user approval**, then create a new branch, commit, push, and report the actual GitHub Actions run status.

## 7. RUNBOOK (`docs/RUNBOOK.md`)
- Write `docs/RUNBOOK.md` covering concise step-by-step procedures for:
  1. Deploy & preflight check
  2. Rollback (Vercel / Git)
  3. Late payment / expired token (`POST /api/admin/registrations/[id]/payment` `reissue_token`)
  4. Wrong UTR (`correct_utr` + `AdminAuditLog`)
  5. Failed job recovery (`POST /api/admin/jobs/recover` / `/api/cron/recover-jobs`)
  6. Data breach response (revoke secrets, rotate `ADMIN_SESSION_SECRET` / `MONGODB_URI` / `SMTP_PASS`, audit logs, notify affected users)

## 8. CONTENT (Placeholder Inventory)
- Scan `src/data/events.ts`, `src/lib/seo.ts`, `docs/SEO.md`, and `public/` and list **every** `[PLACEHOLDER]`, `TBD`, `TBA`, missing asset (`public/og-image.png`), and unconfirmed date/venue/price/contact the user must fill. Invent nothing.

---

## Final Deliverable Format
- End with a **GO or NO-GO** table: `item | PASS, FAIL or NOT TESTED | evidence | owner`.
- Any `NOT TESTED` item on **registration**, **payment**, or **secrets** means **NO-GO**.

**Waiting for your approval (and your hosting/plan answer + Apps Script code if available) to proceed.**


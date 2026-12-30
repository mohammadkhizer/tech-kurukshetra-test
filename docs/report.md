# Tech-Kurukshetra: Brutally Honest Engineering & Security Audit (`report.md`)

**Initial Audit Date:** 2026-12-30  
**Last Updated:** 2026-12-30 (Post Phase 7)  
**Scope:** Cross-verification of `docs/PRD.md`, `docs/TRD.md`, `docs/SDD.md`, `docs/Security.md`, `docs/SEO.md`, `docs/Design and add structured event metadata.md`, `prompts/phase5.md`, `prompts/phase6.md`, `prompts/phase7.md`, `graphify-out/GRAPH_REPORT.md`, and `src/`.

---

## 1. Executive Verdict

**The product/architecture docs (`PRD.md`, `TRD.md`, `SDD.md`) still describe a different stack than the codebase:**
- Those docs specify **Firebase + Firestore + Firebase Auth + Google GenAI (Genkit)** + **GitHub Actions CI/CD**.
- The actual codebase is **Next.js 15.5.31 + React 19 + MongoDB/Mongoose 9.8.1 + custom HMAC-SHA256 cookie auth + Nodemailer + Google Apps Script**, with **zero Firebase dependencies** and **zero active Genkit flows** (`src/ai/genkit.ts` is unused).

**Security, SEO & Verification Status (Phases 1–7):**
- All **P0** and **P1** code vulnerabilities, single-use hashed `paymentToken` UTR ownership, admin token reissue & UTR correction with `AdminAuditLog`, Vercel Cron job recovery (`vercel.json` + `CRON_SECRET`), Sheets formula-injection neutralization, CI workflow, and SEO technical controls are implemented and verified (`npm test`: `9/9` passing against `mongodb-memory-server`, `tsc --noEmit`: `exit 0`, `eslint .`: `exit 0`, `next build`: `exit 0`).
- **Remaining unverified / open items:** Staging Atlas E2E & read-only HTML-entity/`techaura26` count (`ENOTFOUND` SRV DNS in this environment), green GitHub Actions CI run (awaiting explicit push approval), credential rotation, DPDP/privacy policy decisions, and placeholder event content in `src/data/events.ts`.

---

## 2. Docs vs. Codebase Reality Matrix

| Area | Claimed in `PRD.md` / `TRD.md` / `SDD.md` | Actual State in Codebase | Status |
| :--- | :--- | :--- | :--- |
| **Database** | Firebase 11.9.1 / Firestore | MongoDB Atlas via `mongoose` (`^9.8.1`), 13 models in `src/lib/models/` (including `AdminAuditLog`, `BackgroundJob`, `RateLimit`, `SiteConfig`). Zero `firebase` deps in `package.json`. | **Contradicts Docs** |
| **Authentication** | Firebase Auth + JWT validation | Custom `tk_admin_session` cookie (`src/lib/admin-auth.ts`) using Web Crypto `HMAC-SHA256` + `scrypt` (`src/lib/password-hash.ts`), with verified legacy SHA-256 -> `scrypt` migration on login. | **Fixed & Verified; Contradicts Docs** |
| **AI / Genkit** | GenAI coding/ideation assistants | `src/ai/genkit.ts` & `src/ai/dev.ts` are unused (`0` imports in `src/`). | **Vaporware / Dead Code** |
| **Env Variables** | `NEXT_PUBLIC_FIREBASE_*`, `GOOGLE_GENAI_API_KEY` | Server-only `MONGODB_URI`, `ADMIN_SESSION_SECRET`, `CRON_SECRET`, `GOOGLE_SCRIPT_URL`, `SMTP_*`. `.env.example` scrubbed to placeholders. `NEXT_PUBLIC_EVENT_DATE` is DB-backed via `SiteConfig`. | **Fixed; Contradicts Docs** |
| **Dependencies** | Next.js 15, sharp | `next` `15.5.31`; `sharp` `0.35.6`; `server-only` added; `mongodb-memory-server@12.1.0` added for isolated tests. | **Fixed** |
| **Linting & CI/CD** | ESLint + GitHub Actions | `eslint` & `eslint-config-next` installed; `ignoreBuildErrors` & `ignoreDuringBuilds` removed from `next.config.ts`; `.github/workflows/ci.yml` added (`typecheck`, `lint`, `test`, `build`). 5 pre-existing stylistic/React-19 rules set to `warn` in `eslint.config.mjs`. | **Fixed (Local); CI Push Pending** |
| **Caching & Headers** | Edge caching + security headers | `Cache-Control: no-store` scoped to `/admin/:path*`, `/api/admin/:path*`, `/api/sheets`. Security headers (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`) applied site-wide in `src/middleware.ts`. | **Fixed & Verified** |
| **Payment Verification & Admin Recovery** | Registration & payment workflow | `POST /api/registration/save` forces `paymentStatus: 'pending'` and issues a one-time 32-byte `paymentToken` (`SHA-256` hash + 30-min expiry). `POST /api/payment/verify` validates `paymentToken`, rejects duplicate UTRs (`409`), and records `pending_verification`. `POST /api/admin/registrations/[id]/payment` lets admins reissue tokens or correct UTRs with non-PII `AdminAuditLog`. | **Fixed & Verified** |
| **Job Recovery & Cron** | Reliable async email & Sheets sync | `vercel.json` schedules `/api/cron/recover-jobs` every 5 min (`*/5 * * * *`) with `CRON_SECRET` `timingSafeEqual` auth; `POST /api/admin/jobs/recover` provides manual admin trigger. Uses atomic `lockedAt` claiming. **Duplicate risk:** at-least-once delivery if a crash occurs *after* external HTTP/SMTP `200` and *before* MongoDB writes `status: 'completed'` (`'JOB ID'` is sent to Sheets for downstream dedup). | **Fixed & Verified (Risk Documented)** |
| **SEO (`docs/SEO.md`)** | Unique meta, `noindex` admin, valid JSON-LD | `admin/layout.tsx` sets `noindex, nofollow`; `arenas/[slug]/layout.tsx` generates per-event metadata; `arenas/[slug]/page.tsx` suppresses `Event` JSON-LD when fields are placeholders; `robots.ts` & `sitemap.ts` linked; `0` `techaura26` refs. | **Fixed (Code); Content TODOs Remain** |

---

## 3. Phase 5–7 Verification Summary (`tests/security.test.mjs`)

| Check | Result | Evidence |
| :--- | :--- | :--- |
| Anonymous & forged-cookie `401` | **PASS** | `tests/security.test.mjs` Tests 1–2 (`401` on `/api/sheets`, `/api/admin/*`, `/api/cron/recover-jobs`). |
| Legacy SHA-256 login + `scrypt` upgrade | **PASS** | `tests/security.test.mjs` Test 3 (`200`, `HttpOnly` cookie, `passwordHash` upgraded to `scrypt:`). |
| Hashed, expiring `paymentToken` + `409` dup UTR | **PASS** | `tests/security.test.mjs` Test 4 (missing `400`, wrong `403`, valid `200`, reuse `403`, dup UTR `409`, expired `403`). |
| Sheets formula injection neutralization | **PASS** | `tests/security.test.mjs` Test 5 (`=HYPERLINK(...)` -> `'=HYPERLINK(...)`). |
| Concurrent crashed job recovery (no dup) | **PASS** | `tests/security.test.mjs` Test 6 (concurrent `POST /api/admin/jobs/recover` -> `spyHits === 1`, `status === 'completed'`). |
| Rate limiter `429` + `Retry-After` | **PASS** | `tests/security.test.mjs` Test 7 (`429` with positive `Retry-After`). |
| Admin token reissue & UTR correction + audit log | **PASS** | `tests/security.test.mjs` Test 8 (anon `401`, reissue `200`, dup UTR `409`, correct `200`, `2` `adminauditlogs` entries). |
| Cron `CRON_SECRET` auth & crash-after-send test | **PASS** | `tests/security.test.mjs` Test 9 (wrong secret `401`, valid `200`, `spyHits` `1 -> 2` confirming at-least-once risk, `lastSpyJobId` set). |
| Typecheck, Lint, Build | **PASS** | `TYPECHECK_EXIT=0`, `LINT_EXIT=0` (`0` errors, `257` warnings), `BUILD_EXIT=0`, `TEST_EXIT=0` (`9/9`). |
| Staging Atlas E2E & Read-Only DB Count | **NOT TESTED** | Remote Atlas SRV DNS unreachable (`ENOTFOUND _mongodb._tcp.cluster0.drjlhcy.mongodb.net`). |
| Green GitHub Actions Run | **NOT TESTED** | `.github/workflows/ci.yml` ready locally; awaiting explicit push approval. |

---

## 4. Remaining Open Actions (Owner / Operational)

1. **Rotate Exposed Credentials:** Revoke the previously committed Gmail App Password (`SMTP_PASS`), set a fresh 32+ char `ADMIN_SESSION_SECRET` and `CRON_SECRET`, and rotate `MONGODB_URI` / `GOOGLE_SCRIPT_URL` if ever shared.
2. **Staging Atlas E2E & Read-Only DB Audit:** Provide/fix the reachable Atlas URI to run E2E staging tests and the read-only count for HTML entities / `techaura26` URLs.
3. **Approve Git Push for CI:** Approve committing non-secret files and pushing to GitHub to observe a green Actions run.
4. **Personal Data / DPDP Compliance (`docs/Security.md`):** Define participant data deletion date, breach response plan, and under-18 parental consent workflow.
5. **SEO Content & Assets (`docs/SEO.md`) & Doc Alignment:** Add `public/og-image.png`, replace `[PLACEHOLDER]` fields in `src/data/events.ts`, remove unused `src/ai/` / `genkit` deps (or implement flows), and align `PRD.md`/`TRD.md`/`SDD.md` with MongoDB/Next.js.

# Phase 9 Plan: Final Fixes and Rehearsal (No New Features)

**Note on Skills:** `quality-gate`, `gap-analysis`, and `scope-guard` skill files do not exist in `~/.gemini/config/skills/` or `.agents/skills/`. This plan enforces strict quality gates, gap checks, and scope boundaries.

---

## 1. Payment Link Fragment (`/register?orderId=<id>#token=<token>`)
- **Admin Dashboard (`src/app/(site)/admin/dashboard/page.tsx`):**
  - Change generated link from `?orderId=...&token=...` to `/register?orderId=${encodeURIComponent(targetId)}#token=${encodeURIComponent(json.paymentToken)}`.
- **Register Page (`src/app/(site)/register/page.tsx`):**
  - Read `#token=` from `window.location.hash` on the client (never from query params, never sent in HTTP `Referer` or server logs).
  - Immediately clear the fragment from the address bar via `window.history.replaceState(null, '', window.location.pathname + window.location.search)` once read into React state.
  - Never log or send the token to analytics.
- **Tests:**
  - Verify valid, expired, reused, and wrong tokens (`tests/security.test.mjs` + client fragment parsing check).

## 2. Runbook Hardening (`docs/RUNBOOK.md`) & Registration Disable Check
- **Rollback:** Explicitly forbid promoting any build made before the security fixes or latest secret rotation. If no compatible prior build is safe, disable registration and deploy a forward fix.
- **Breach:** Contain and report to CERT-In **in parallel**; state that the 6-hour clock starts when the incident is noticed, and **save logs first** before rotating/restarting.
- **Failed Jobs:** Require checking whether the email or Google Sheet row already exists before retrying.
- **Registration Disable Gap & Smallest Proposal (Ask Before Building):**
  - *Current state:* `src/app/(site)/register/page.tsx:25` hardcodes `const REGISTRATIONS_OPEN = true;`, and `POST /api/registration/save` has no disable check. There is **no runtime kill-switch** without a code change + redeploy.
  - *Smallest fix (ask before building):* Check `process.env.REGISTRATIONS_OPEN === 'false'` (or `SiteConfig.registrationsOpen`) in `POST /api/registration/save` (`503`) and expose `registrationsOpen` in `GET /api/config` for `/register`.

## 3. Verification Gates
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`; show exact output.

## 4. Rehearsal on Confirmed Staging DB (Test Data Only)
- Attempt rehearsal on a confirmed staging DB (test data only) for: expired token, wrong UTR, duplicate UTR, failed email, and rollback.
- If staging or hosting is unavailable (e.g., Atlas SRV `ENOTFOUND`), mark **NOT TESTED** honestly.

---

## Final Deliverable Format
End with `item | PASS, FAIL or NOT TESTED | evidence | owner`, followed by **GO** or **NO-GO** (any `FAIL` or `NOT TESTED` on payment, secrets, database, or rollback means **NO-GO**).

**Waiting for your approval to execute (and let me know if you also want the registration kill-switch built).**

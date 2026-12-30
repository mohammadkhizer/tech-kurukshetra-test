# Tech-Kurukshetra Operations Runbook

## Contacts (Replace Placeholders Before Launch)
- **Incident Lead:** `[INCIDENT_LEAD_NAME / CONTACT]`
- **Hosting / Deploy Admin:** `[HOSTING_ADMIN_NAME / CONTACT]`
- **Finance / Bank Statement Verifier:** `[FINANCE_VERIFIER_NAME / CONTACT]`
- **Security / DPO Contact (CERT-In & DPDP):** `[DPO_OR_SECURITY_CONTACT]`

---

## 1. Deploy & Preflight
1. Ensure all secrets are set in the hosting environment (never commit `.env`):
   - `MONGODB_URI`, `ADMIN_SESSION_SECRET` (>= 32 chars), `CRON_SECRET` (>= 16 chars), `NEXT_PUBLIC_SITE_URL`, `SMTP_*`, `GOOGLE_SCRIPT_URL`.
2. Run pre-deploy gates locally or in CI:
   ```bash
   npm run preflight
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```
3. **Redeploy after rotation:** Changing environment variables in Vercel/hosting does **not** update running or cached serverless instances — always trigger a fresh **Redeploy** after any secret or config change.
4. Verify `GET /robots.txt`, `GET /sitemap.xml`, and `GET /api/events` return `200`, and `GET /api/sheets` returns `401` when unauthenticated.

## 2. Safe Rollback
1. **Never promote an unsafe build:** Never promote or roll back to any build made before the security fixes or before the latest secret rotation, and never roll back across incompatible DB/auth formats (e.g., `scrypt` hashes).
2. **If no prior build is safe:** Disable registration (note: `REGISTRATIONS_OPEN` in `src/app/(site)/register/page.tsx` currently requires a code change + redeploy) and deploy a forward fix.
3. **Vercel (only when safe & compatible):** Open Vercel Dashboard -> Deployments -> select the known-safe deployment -> **Promote to Production**, or `git revert <commit-sha>` and push. Never force-push or rewrite shared history.

## 3. Late Payment / Expired `paymentToken`
1. Log in to `/admin/auth` and open `/admin/dashboard` -> Registrations -> **Edit** on the target `orderId`.
2. Click **Reissue Payment Token** (calls `POST /api/admin/registrations/<orderId>/payment` with `{ "action": "reissue_token" }`, writes `AdminAuditLog`).
3. Send the student the generated `/register?orderId=<orderId>#token=<paymentToken>` link (valid 30 minutes; `#token=` stays client-side and is cleared from the address bar).
4. The student enters their 12-digit UTR in the form on `/register` (submits to `POST /api/payment/verify`), moving status to `pending_verification`.

## 4. Wrong UTR & Bank Statement Verification
1. Before marking any registration `completed`, `[FINANCE_VERIFIER_NAME / CONTACT]` must confirm on the bank/UPI statement:
   - **Payee:** Credited to the official fest/college bank account or VPA.
   - **Amount:** Exact match to the event's `entryFee` (no partial payments).
   - **UTR:** Unique 12-digit reference matching the participant's submission.
2. In `/admin/dashboard` -> Registrations -> **Edit**, update UTR / status and save (calls `POST /api/admin/registrations/<orderId>/payment` with `action: "correct_utr"`, rejects duplicate UTRs with `409`, and logs masked `****1234` to `adminauditlogs`).

## 5. Failed / Interrupted Background Jobs
- **Deduplication check first:** Before retrying any failed email or Sheets sync job, check whether the confirmation email was already sent (SMTP/provider logs) or the Google Sheet row (`JOB ID` / `ORDER ID`) already exists.
- **Automatic:** Scheduled trigger calls `GET /api/cron/recover-jobs` with `Authorization: Bearer <CRON_SECRET>`.
- **Manual:** Authenticated admin calls `POST /api/admin/jobs/recover`.
- **Inspect Dead Letters:** Query `backgroundjobs` where `status: "failed"` (`attempts >= maxRetries`), inspect `lastError`, fix upstream config (SMTP or `GOOGLE_SCRIPT_URL`), reset `attempts: 0, status: "pending"`, and trigger recovery.

## 6. Data Breach Response (CERT-In 6-Hour Rule)
1. **Save logs first:** Immediately snapshot/export `adminauditlogs`, server access logs, and `registrations` metadata before rotating or restarting instances.
2. **Contain and report in parallel:** `[DPO_OR_SECURITY_CONTACT]` and `[INCIDENT_LEAD_NAME / CONTACT]` must report qualifying cybersecurity incidents to **CERT-In within 6 hours** (the 6-hour clock starts when the incident is noticed or brought to notice) **while** containing the breach in parallel.
3. **Rotate & Redeploy:** Rotate `ADMIN_SESSION_SECRET`, `CRON_SECRET`, `MONGODB_URI` database user password, `SMTP_PASS`, and `GOOGLE_SCRIPT_URL`, then **redeploy immediately** so old session cookies and credentials stop working.
4. **Notify:** Follow `docs/Security.md` and applicable DPDP notification obligations for affected participants.

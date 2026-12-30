Security Policy
Reporting a vulnerability
Email [SECURITY CONTACT] privately. Do not open a public issue.
Include the steps, the impact and the affected URL.
Do not access, change or share other people’s data.
We aim to acknowledge reports within [N] days.
Required controls

These are requirements. They do not claim that the current code meets them.

Authentication and authorization
Admin sessions are signed with HMAC-SHA256, with expiry and secure random nonces.
Passwords are hashed with scrypt or Argon2.
No fallback secrets. Production fails to start if a secret is missing.
Session cookies are HttpOnly, Secure and SameSite.
Every private route checks authorization inside the handler, not only in middleware.
Input and output
Validate all input with Zod on the server.
Block MongoDB operator injection.
Store raw text and URLs. Escape at output.
Payments
A UTR format check is not payment verification.
Store new payments as pending, reject duplicate UTRs, and match amounts against the bank statement.
Secrets and configuration
Secrets live in environment variables. .env.example holds placeholders only.
Allow exact image hosts only, with no wildcards.
Apply security headers to all routes.
Use shared-store rate limits on login, registration and contact.
Dependencies
Keep Next.js at a patched release (15.x: 15.5.31 or later as of 30 December 2026).
Keep sharp at 0.35.5 or later and Node.js on a patched release.
Run npm audit before each release.
Personal data
Collect only what registration needs, and say why.
Set a deletion date for participant data.
Keep a breach response plan.
Handle participants under 18 separately, including parental consent where required.
If operating in India, review DPDP duties. Most DPDP Rules obligations are scheduled for 13 May 2027.
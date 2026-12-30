import fs from 'node:fs';
import path from 'node:path';

// Load .env if present (without overriding already-set process.env)
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

const errors = [];
const warnings = [];

function isPlaceholder(val) {
  return !val || /replace_with|<username>|<password>|<cluster-host>|<script_id>|example\.com/i.test(val);
}

// 1. MONGODB_URI
const mongoUri = process.env.MONGODB_URI || '';
if (isPlaceholder(mongoUri) || !/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
  errors.push('MONGODB_URI is missing, placeholder, or invalid.');
}

// 2. ADMIN_SESSION_SECRET
const sessionSecret = process.env.ADMIN_SESSION_SECRET || '';
if (isPlaceholder(sessionSecret) || sessionSecret.length < 32) {
  errors.push('ADMIN_SESSION_SECRET is missing, placeholder, or shorter than 32 characters.');
}

// 3. CRON_SECRET
const cronSecret = process.env.CRON_SECRET || '';
if (isPlaceholder(cronSecret) || cronSecret.length < 16) {
  errors.push('CRON_SECRET is missing, placeholder, or shorter than 16 characters.');
}

// 4. NEXT_PUBLIC_SITE_URL
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || '';
if (isPlaceholder(siteUrl) || !/^https?:\/\//.test(siteUrl)) {
  warnings.push('NEXT_PUBLIC_SITE_URL is missing or placeholder (defaults to https://www.techkurukshetra.in).');
}

// 5. Optional integrations
if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || isPlaceholder(process.env.SMTP_PASS)) {
  warnings.push('SMTP_* credentials incomplete/placeholder: emails will run in simulated log mode.');
}
if (!process.env.GOOGLE_SCRIPT_URL || isPlaceholder(process.env.GOOGLE_SCRIPT_URL)) {
  warnings.push('GOOGLE_SCRIPT_URL not configured: external Google Sheets webhook sync will be skipped.');
}

for (const w of warnings) {
  console.warn(`[PREFLIGHT WARN] ${w}`);
}

if (errors.length > 0) {
  for (const e of errors) {
    console.error(`[PREFLIGHT FAIL] ${e}`);
  }
  process.exit(1);
}

console.log('[PREFLIGHT PASS] All required environment variables are present and valid.');


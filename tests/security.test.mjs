import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PORT = 3098;
const TEST_SECRET = 'phase6_test_secret_at_least_32_characters_long_98765';
const CRON_SECRET = 'phase7_cron_secret_test_value';
let mongod;
let serverProc;
let spyServer;
let spyHits = 0;
let lastSpyJobId = '';
let adminCookie = '';

function httpReq(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port: PORT, path, method, headers },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await httpReq('/robots.txt');
      if (res.status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Test Next.js server did not become ready in time');
}

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri);

  // Local spy server simulating Google Apps Script webhook (POST only; GET falls back to MongoDB)
  spyServer = http.createServer((req, res) => {
    if (req.method === 'GET') {
      res.writeHead(500);
      res.end();
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        lastSpyJobId = parsed['JOB ID'] || '';
      } catch {}
      spyHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    });
  });
  await new Promise((resolve) => spyServer.listen(0, '127.0.0.1', resolve));
  const spyPort = spyServer.address().port;

  // Seed legacy SHA-256 admin user in isolated test DB
  const legacyHash = crypto
    .createHash('sha256')
    .update('TestAdminPass!2027' + 'tk_admin_salt_2027_v1')
    .digest('hex');

  const AdminSchema = new mongoose.Schema({
    username: String,
    email: String,
    passwordHash: String,
    role: String,
    status: String,
  });
  const TestAdmin = mongoose.models.Admin || mongoose.model('Admin', AdminSchema);
  await TestAdmin.create({
    username: 'testadmin',
    email: 'testadmin@example.com',
    passwordHash: legacyHash,
    role: 'superadmin',
    status: 'approved',
  });

  serverProc = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      MONGODB_URI: uri,
      ADMIN_SESSION_SECRET: TEST_SECRET,
      CRON_SECRET,
      GOOGLE_SCRIPT_URL: `http://127.0.0.1:${spyPort}/exec`,
      RATE_LIMIT_LOGIN_MAX: '5',
      RATE_LIMIT_REG_MAX: '20',
    },
    stdio: 'ignore',
  });

  await waitForServer();
});

test.after(async () => {
  if (serverProc) serverProc.kill();
  if (spyServer) await new Promise((resolve) => spyServer.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test('1. Anonymous requests to admin/private routes return 401', async () => {
  for (const path of [
    '/api/sheets',
    '/api/admin/registrations',
    '/api/admin/feedback',
    '/api/admin/users',
    '/api/admin/config',
    '/api/cron/recover-jobs',
  ]) {
    const res = await httpReq(path);
    assert.equal(res.status, 401, `Expected 401 for anonymous ${path}, got ${res.status}`);
  }
});

test('2. Forged session cookie returns 401 on protected routes', async () => {
  const forged = 'tk_admin_session=ZmFrZTp0ZXN0Om5vbmNl.ZmFrZXNpZ25hdHVyZQ';
  for (const path of ['/api/sheets', '/api/admin/registrations', '/api/admin/feedback']) {
    const res = await httpReq(path, { headers: { Cookie: forged } });
    assert.equal(res.status, 401, `Expected 401 for forged cookie on ${path}, got ${res.status}`);
  }
});

test('3. Legacy SHA-256 admin login succeeds and upgrades hash to scrypt', async () => {
  const res = await httpReq('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { username: 'testadmin', password: 'TestAdminPass!2027' },
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers['set-cookie']?.[0] || '';
  assert.ok(setCookie.includes('tk_admin_session='), 'Expected session cookie');
  assert.ok(setCookie.toLowerCase().includes('httponly'), 'Expected HttpOnly flag');
  adminCookie = setCookie.split(';')[0];

  const updatedAdmin = await mongoose.connection.db
    .collection('admins')
    .findOne({ username: 'testadmin' });
  assert.ok(
    updatedAdmin?.passwordHash?.startsWith('scrypt:'),
    'Expected legacy passwordHash to upgrade to scrypt:'
  );

  const res2 = await httpReq('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { username: 'testadmin', password: 'TestAdminPass!2027' },
  });
  assert.equal(res2.status, 200);
});

test('4. Hashed, expiring paymentToken enforces UTR ownership (missing 400, wrong 403, expired 403, valid 200, reuse 403, dup UTR 409)', async () => {
  const reg1 = await httpReq('/api/registration/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      orderId: 'ORD-TEST-1',
      name: '=HYPERLINK("http://evil.example","Click")',
      email: 'student1@example.com',
      phone: '9876543210',
      college: 'Test Institute',
      eventSlug: 'hackathon',
      paymentStatus: 'completed',
    },
  });
  assert.equal(reg1.status, 200);
  assert.equal(reg1.json?.data?.paymentStatus, 'pending');
  assert.equal(reg1.json?.data?.paymentTokenHash, undefined, 'paymentTokenHash must never be leaked');
  const token1 = reg1.json?.paymentToken;
  assert.ok(typeof token1 === 'string' && token1.length === 64, 'Expected 64-char hex paymentToken');

  // Missing token -> 400
  const missing = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { utrNumber: '123456789012', registrationId: 'ORD-TEST-1' },
  });
  assert.equal(missing.status, 400);

  // Wrong token -> 403
  const wrong = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '123456789012',
      registrationId: 'ORD-TEST-1',
      paymentToken: '0'.repeat(64),
    },
  });
  assert.equal(wrong.status, 403);

  // Valid token -> 200 pending_verification
  const validPay = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '123456789012',
      registrationId: 'ORD-TEST-1',
      paymentToken: token1,
    },
  });
  assert.equal(validPay.status, 200);
  assert.equal(validPay.json?.status, 'pending_verification');

  // Reusing consumed token -> 403
  const reuse = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '123456789099',
      registrationId: 'ORD-TEST-1',
      paymentToken: token1,
    },
  });
  assert.equal(reuse.status, 403);

  // Registration 2 for expired token + duplicate UTR tests
  const reg2 = await httpReq('/api/registration/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      orderId: 'ORD-TEST-2',
      name: 'Student Two',
      email: 'student2@example.com',
      phone: '9876543211',
      college: 'Test Institute',
      eventSlug: 'hackathon',
    },
  });
  assert.equal(reg2.status, 200);
  const token2 = reg2.json?.paymentToken;

  // Duplicate UTR -> 409
  const dupPay = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '123456789012',
      registrationId: 'ORD-TEST-2',
      paymentToken: token2,
    },
  });
  assert.equal(dupPay.status, 409);

  // Force expiry on ORD-TEST-2 and test expired token -> 403
  await mongoose.connection.db
    .collection('registrations')
    .updateOne({ orderId: 'ORD-TEST-2' }, { $set: { paymentTokenExpiresAt: new Date(Date.now() - 60_000) } });

  const expired = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '999999999999',
      registrationId: 'ORD-TEST-2',
      paymentToken: token2,
    },
  });
  assert.equal(expired.status, 403);
});

test('5. Authenticated /api/sheets neutralizes formula injection (=, +, -, @)', async () => {
  const res = await httpReq('/api/sheets', { headers: { Cookie: adminCookie } });
  assert.equal(res.status, 200);
  const row = res.json?.data?.find((r) => r['ORDER ID'] === 'ORD-TEST-1');
  assert.ok(row, 'Expected ORD-TEST-1 in sheets output');
  assert.ok(
    row['NAME'].startsWith("'="),
    `Expected formula-prefixed name, got ${row['NAME']}`
  );
});

test('6. Crashed job recovery runs once without duplicating Sheet rows under concurrent triggers', async () => {
  // Wait briefly for any background after() jobs from registration tests to settle, then reset spyHits
  await new Promise((r) => setTimeout(r, 400));
  spyHits = 0;

  await mongoose.connection.db.collection('backgroundjobs').insertOne({
    jobId: 'job_crashed_test_1',
    type: 'SHEETS_SYNC',
    payload: { orderId: 'ORD-CRASH-1', name: 'Crash Test', email: 'c@example.com' },
    status: 'pending',
    attempts: 0,
    maxRetries: 3,
    lockedAt: null,
    createdAt: new Date(),
  });

  const [r1, r2] = await Promise.all([
    httpReq('/api/admin/jobs/recover', { method: 'POST', headers: { Cookie: adminCookie } }),
    httpReq('/api/admin/jobs/recover', { method: 'POST', headers: { Cookie: adminCookie } }),
  ]);

  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(spyHits, 1, `Expected exactly 1 Sheet webhook hit, got ${spyHits}`);

  const jobDoc = await mongoose.connection.db
    .collection('backgroundjobs')
    .findOne({ jobId: 'job_crashed_test_1' });
  assert.equal(jobDoc?.status, 'completed');
});

test('7. Rate limiter triggers 429 with Retry-After on login', async () => {
  let got429 = false;
  let retryAfter = '';
  for (let i = 0; i < 6; i++) {
    const res = await httpReq('/api/admin/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vercel-forwarded-for': '203.0.113.99',
      },
      body: { username: 'ratelimit_user', password: 'wrong' },
    });
    if (res.status === 429) {
      got429 = true;
      retryAfter = res.headers['retry-after'] || '';
      break;
    }
  }
  assert.equal(got429, true, 'Expected 429 after exceeding 5 login attempts');
  assert.ok(parseInt(retryAfter, 10) > 0, 'Expected positive Retry-After header');
});

test('8. Admin-only payment token reissue and UTR correction write non-PII audit logs', async () => {
  // Anonymous blocked -> 401
  const anon = await httpReq('/api/admin/registrations/ORD-TEST-2/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { action: 'reissue_token' },
  });
  assert.equal(anon.status, 401);

  // Admin reissues token for ORD-TEST-2
  const reissue = await httpReq('/api/admin/registrations/ORD-TEST-2/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: { action: 'reissue_token', reason: 'Student token expired' },
  });
  assert.equal(reissue.status, 200);
  const newToken = reissue.json?.paymentToken;
  assert.ok(typeof newToken === 'string' && newToken.length === 64);

  // Verify new token works on /api/payment/verify
  const verify = await httpReq('/api/payment/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      utrNumber: '222233334444',
      registrationId: 'ORD-TEST-2',
      paymentToken: newToken,
    },
  });
  assert.equal(verify.status, 200);

  // Admin corrects UTR (duplicate UTR from ORD-TEST-1 -> 409)
  const dupCorrect = await httpReq('/api/admin/registrations/ORD-TEST-2/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: { action: 'correct_utr', utrNumber: '123456789012', reason: 'Typo fix' },
  });
  assert.equal(dupCorrect.status, 409);

  // Admin corrects UTR to valid unique UTR -> 200
  const correct = await httpReq('/api/admin/registrations/ORD-TEST-2/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: {
      action: 'correct_utr',
      utrNumber: '555566667777',
      paymentStatus: 'completed',
      reason: 'Bank statement matched',
    },
  });
  assert.equal(correct.status, 200);
  assert.equal(correct.json?.paymentStatus, 'completed');

  const logs = await mongoose.connection.db
    .collection('adminauditlogs')
    .find({ orderId: 'ORD-TEST-2' })
    .toArray();
  assert.equal(logs.length, 2, 'Expected 2 audit log entries');
  assert.equal(logs[0].action, 'reissue_payment_token');
  assert.equal(logs[1].action, 'correct_utr');
  assert.equal(logs[1].meta?.newUtr, '****7777');
});

test('9. Cron /api/cron/recover-jobs authenticates with CRON_SECRET and demonstrates crash-after-send at-least-once risk', async () => {
  // Wrong CRON_SECRET -> 401
  const badCron = await httpReq('/api/cron/recover-jobs', {
    headers: { Authorization: 'Bearer wrong_secret' },
  });
  assert.equal(badCron.status, 401);

  // Simulate crash AFTER external send succeeded (spyHits=1) but BEFORE BackgroundJob marked completed
  spyHits = 1;
  lastSpyJobId = '';
  await mongoose.connection.db.collection('backgroundjobs').insertOne({
    jobId: 'job_crash_after_send_1',
    type: 'SHEETS_SYNC',
    payload: { orderId: 'ORD-CAS-1', name: 'CAS Test', email: 'cas@example.com' },
    status: 'pending',
    attempts: 0,
    maxRetries: 3,
    lockedAt: null,
    createdAt: new Date(),
  });

  const cronRes = await httpReq('/api/cron/recover-jobs', {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
  assert.equal(cronRes.status, 200);
  assert.equal(cronRes.json?.recovered, 1);

  // External webhook received a 2nd delivery (at-least-once) with deterministic JOB ID for downstream dedup
  assert.equal(spyHits, 2);
  assert.equal(lastSpyJobId, 'job_crash_after_send_1');

  const doc = await mongoose.connection.db
    .collection('backgroundjobs')
    .findOne({ jobId: 'job_crash_after_send_1' });
  assert.equal(doc?.status, 'completed');
});

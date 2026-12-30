import 'server-only';
import { cookies } from 'next/headers';

const ADMIN_COOKIE_NAME = 'tk_admin_session';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function getSecretKey(): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'ADMIN_SESSION_SECRET is missing or shorter than 32 characters. Refusing to sign/verify admin sessions.'
    );
  }
  return secret;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa !== 'undefined' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  if (typeof atob !== 'undefined') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function importHmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

/**
 * Creates an Edge-compatible HMAC-SHA256 signed session token with a random nonce.
 */
export async function createAdminSessionToken(username: string = 'admin'): Promise<string> {
  const secret = getSecretKey();
  const timestamp = Date.now();
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const payload = `${username}:${timestamp}:${nonce}`;
  const enc = new TextEncoder();
  const payloadBytes = enc.encode(payload);

  const key = await importHmacKey(secret, 'sign');
  const sigBuf = await crypto.subtle.sign('HMAC', key, payloadBytes);

  return `${toBase64Url(payloadBytes)}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

/**
 * Verifies an incoming HMAC-SHA256 admin session token. Works in Edge Middleware and Node.js.
 */
export async function verifyAdminSessionToken(token: string): Promise<boolean> {
  if (!token) return false;

  try {
    const parts = token.split('.');
    if (parts.length !== 2) return false;

    const [payloadB64, sigB64] = parts;
    const payloadBytes = fromBase64Url(payloadB64);
    const sigBytes = fromBase64Url(sigB64);

    const secret = getSecretKey();
    const key = await importHmacKey(secret, 'verify');
    const isValidSig = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      payloadBytes as BufferSource
    );
    if (!isValidSig) return false;

    const payloadStr = new TextDecoder().decode(payloadBytes);
    const fields = payloadStr.split(':');
    if (fields.length !== 3) return false;

    const [user, timestampStr, nonce] = fields;
    if (!user || !nonce) return false;

    const timestamp = parseInt(timestampStr, 10);
    if (isNaN(timestamp)) return false;
    if (Date.now() - timestamp > MAX_AGE_MS || timestamp > Date.now() + 60_000) return false;

    return true;
  } catch {
    return false;
  }
}

/**
 * Server-side helper to verify admin authentication from cookies.
 */
export async function verifyAdminAuth(): Promise<boolean> {
  const cookieStore = await cookies();
  const session = cookieStore.get(ADMIN_COOKIE_NAME);
  if (!session?.value) return false;

  return verifyAdminSessionToken(session.value);
}

/**
 * Returns the authenticated admin username from the session cookie, or null if invalid.
 */
export async function getAdminActor(): Promise<string | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get(ADMIN_COOKIE_NAME);
  if (!session?.value) return null;

  const valid = await verifyAdminSessionToken(session.value);
  if (!valid) return null;

  try {
    const [payloadB64] = session.value.split('.');
    const payloadStr = new TextDecoder().decode(fromBase64Url(payloadB64));
    return payloadStr.split(':')[0] || 'admin';
  } catch {
    return 'admin';
  }
}

export { ADMIN_COOKIE_NAME };

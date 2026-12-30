import 'server-only';
import crypto from 'node:crypto';

const SCRYPT_PREFIX = 'scrypt:';
const LEGACY_SALT = 'tk_admin_salt_2027_v1';

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

/**
 * Hashes a password with scrypt and a 16-byte random salt.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt);
  return `${SCRYPT_PREFIX}${salt}:${derived.toString('hex')}`;
}

/**
 * Verifies a password against either a scrypt hash or a legacy SHA-256 hash
 * so existing admins are not locked out during migration.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;

  if (storedHash.startsWith(SCRYPT_PREFIX)) {
    const rest = storedHash.slice(SCRYPT_PREFIX.length);
    const [salt, keyHex] = rest.split(':');
    if (!salt || !keyHex) return false;

    const expectedBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = await scryptAsync(password, salt);
    if (expectedBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, derivedBuf);
  }

  // Legacy SHA-256 compatibility check (upgraded to scrypt on successful login)
  const legacyDigest = crypto
    .createHash('sha256')
    .update(password + LEGACY_SALT)
    .digest('hex');

  const expectedBuf = Buffer.from(storedHash, 'hex');
  const actualBuf = Buffer.from(legacyDigest, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Returns true if the stored hash uses the legacy format and should be rehashed.
 */
export function needsRehash(storedHash: string): boolean {
  return !storedHash.startsWith(SCRYPT_PREFIX);
}


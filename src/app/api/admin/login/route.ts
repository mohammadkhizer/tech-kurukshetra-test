import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { dbConnect } from '@/lib/mongodb';
import Admin from '@/lib/models/Admin';
import { ADMIN_COOKIE_NAME, createAdminSessionToken } from '@/lib/admin-auth';
import { verifyPassword, hashPassword, needsRehash } from '@/lib/password-hash';
import { sanitizeString } from '@/lib/sanitizer';
import { AdminLoginSchema } from '@/lib/schemas';
import { logApiRequest } from '@/lib/logger';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    // 1. Per-IP rate limit (5 per 15 min)
    const ipLimit = await checkRateLimit(
      req,
      'admin_login_ip',
      RATE_LIMITS.adminLogin.max,
      RATE_LIMITS.adminLogin.windowMs
    );
    if (!ipLimit.success) {
      return rateLimitResponse(ipLimit);
    }

    const rawBody = await req.json();
    const parsed = AdminLoginSchema.safeParse(rawBody);

    if (!parsed.success) {
      logApiRequest(req, 400);
      return NextResponse.json(
        { success: false, message: 'Invalid username or password.' },
        { status: 400 }
      );
    }

    const { username: rawUsername, password } = parsed.data;
    const username = sanitizeString(rawUsername)?.toLowerCase();

    // 2. Per-account rate limit (5 per 15 min)
    if (username) {
      const accountLimit = await checkRateLimit(
        req,
        'admin_login_acct',
        RATE_LIMITS.adminLogin.max,
        RATE_LIMITS.adminLogin.windowMs,
        username
      );
      if (!accountLimit.success) {
        return rateLimitResponse(accountLimit);
      }
    }

    const conn = await dbConnect();
    if (conn) {
      const adminDoc = await Admin.findOne({
        $or: [{ username }, { email: username }],
      });

      if (adminDoc) {
        if (adminDoc.status === 'pending') {
          return NextResponse.json(
            { success: false, message: 'Account is pending approval by a superadmin.' },
            { status: 403 }
          );
        }

        const isPasswordValid = await verifyPassword(password, adminDoc.passwordHash);
        if (isPasswordValid) {
          // Transparently upgrade legacy SHA-256 hashes to scrypt on login
          if (needsRehash(adminDoc.passwordHash)) {
            adminDoc.passwordHash = await hashPassword(password);
            await adminDoc.save();
          }

          const cookieStore = await cookies();
          const sessionToken = await createAdminSessionToken(adminDoc.username);

          cookieStore.set(ADMIN_COOKIE_NAME, sessionToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            path: '/',
            maxAge: 60 * 60 * 24 * 7,
          });

          return NextResponse.json({
            success: true,
            message: 'Authentication successful',
            data: {
              username: adminDoc.username,
              email: adminDoc.email,
              role: adminDoc.role,
            },
          });
        }
      }
    }

    return NextResponse.json(
      { success: false, message: 'Invalid username or password.' },
      { status: 401 }
    );
  } catch (err: any) {
    console.error('[POST /api/admin/login] Error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}

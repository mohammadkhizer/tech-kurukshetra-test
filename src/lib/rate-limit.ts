import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import RateLimit from '@/lib/models/RateLimit';

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetInSeconds: number;
}

export const RATE_LIMITS = {
  adminLogin: {
    max: parseInt(process.env.RATE_LIMIT_LOGIN_MAX || '5', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_LOGIN_WINDOW_MS || String(15 * 60 * 1000), 10),
  },
  registrationPayment: {
    max: parseInt(process.env.RATE_LIMIT_REG_MAX || '10', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_REG_WINDOW_MS || String(10 * 60 * 1000), 10),
  },
  contactFeedback: {
    max: parseInt(process.env.RATE_LIMIT_CONTACT_MAX || '5', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_CONTACT_WINDOW_MS || String(10 * 60 * 1000), 10),
  },
  publicRead: {
    max: parseInt(process.env.RATE_LIMIT_READ_MAX || '100', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_READ_WINDOW_MS || String(60 * 1000), 10),
  },
};

/**
 * Extracts client IP only from headers reliably set by the hosting proxy (Vercel / reverse proxy).
 */
export function getClientIp(req: NextRequest): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    return vercelIp.split(',')[0].trim();
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }
  return '127.0.0.1';
}

/**
 * Shared MongoDB TTL atomic counter rate limiter.
 */
export async function checkRateLimit(
  req: NextRequest,
  actionKey: string,
  maxRequests: number,
  windowMs: number,
  customIdentifier?: string
): Promise<RateLimitResult> {
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const windowEndMs = (bucket + 1) * windowMs;
  const resetInSeconds = Math.max(1, Math.ceil((windowEndMs - now) / 1000));

  const identifier = customIdentifier || getClientIp(req);
  const key = `${actionKey}:${identifier}:${bucket}`;

  try {
    const conn = await dbConnect();
    if (!conn) {
      return { success: true, limit: maxRequests, remaining: maxRequests, resetInSeconds };
    }

    const doc = await RateLimit.findOneAndUpdate(
      { key },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date(windowEndMs + 5000) },
      },
      { upsert: true, new: true }
    ).lean() as { count: number } | null;

    const count = doc?.count ?? 1;
    const remaining = Math.max(0, maxRequests - count);

    return {
      success: count <= maxRequests,
      limit: maxRequests,
      remaining,
      resetInSeconds,
    };
  } catch (err) {
    console.error('[RateLimit] Store error (failing open):', err);
    return { success: true, limit: maxRequests, remaining: maxRequests, resetInSeconds };
  }
}

export function rateLimitResponse(result: RateLimitResult, message?: string): NextResponse {
  return NextResponse.json(
    {
      success: false,
      message: message || `Too many requests. Please try again in ${result.resetInSeconds} seconds.`,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(result.resetInSeconds),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(result.resetInSeconds),
      },
    }
  );
}

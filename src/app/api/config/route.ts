import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import SiteConfig from '@/lib/models/SiteConfig';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limitResult = await checkRateLimit(
    req,
    'public_read',
    RATE_LIMITS.publicRead.max,
    RATE_LIMITS.publicRead.windowMs
  );
  if (!limitResult.success) {
    return rateLimitResponse(limitResult);
  }
  try {
    const conn = await dbConnect();
    if (conn) {
      const cfg = await SiteConfig.findOne({ key: 'global' }).lean() as {
        eventDate?: string;
        registrationDeadline?: string;
      } | null;
      return NextResponse.json({
        success: true,
        data: {
          eventDate: cfg?.eventDate || process.env.NEXT_PUBLIC_EVENT_DATE || null,
          registrationDeadline:
            cfg?.registrationDeadline || process.env.NEXT_PUBLIC_REGISTRATION_DEADLINE || null,
        },
      });
    }
  } catch (err) {
    console.error('[GET /api/config] Error:', err);
  }

  return NextResponse.json({
    success: true,
    data: {
      eventDate: process.env.NEXT_PUBLIC_EVENT_DATE || null,
      registrationDeadline: process.env.NEXT_PUBLIC_REGISTRATION_DEADLINE || null,
    },
  });
}


import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import TimelineMilestone from '@/lib/models/TimelineMilestone';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};

export async function GET(req: NextRequest) {
  const limitResult = await checkRateLimit(req, 'public_read', RATE_LIMITS.publicRead.max, RATE_LIMITS.publicRead.windowMs);
  if (!limitResult.success) return rateLimitResponse(limitResult);
  try {
    const conn = await dbConnect();
    if (conn) {
      const items = await TimelineMilestone.find({}).sort({ order: 1 }).lean();
      const formatted = items.map((item: any) => ({
        ...item,
        id: item._id ? item._id.toString() : '',
      }));
      return NextResponse.json({ success: true, data: formatted }, { headers: CACHE_HEADERS });
    }
  } catch (err) {
    console.error('[GET /api/timeline] DB query error:', err);
  }

  return NextResponse.json({ success: true, data: [] }, { headers: CACHE_HEADERS });
}


import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { EVENTS_DATA } from '@/data/events';
import { formatPrize } from '@/lib/format-helpers';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=180, stale-while-revalidate=360',
};

export async function GET(req: NextRequest) {
  const limitResult = await checkRateLimit(req, 'public_read', RATE_LIMITS.publicRead.max, RATE_LIMITS.publicRead.windowMs);
  if (!limitResult.success) return rateLimitResponse(limitResult);
  try {
    const conn = await dbConnect();
    if (conn) {
      const items = await Event.find({}).lean();
      if (items && items.length > 0) {
        const formatted = items.map((item: any) => {
          const cleanPrize = formatPrize(item.prizePool || item.prize);
          return {
            ...item,
            prize: cleanPrize,
            prizePool: cleanPrize,
            id: item._id ? item._id.toString() : item.slug,
          };
        });
        return NextResponse.json({ success: true, data: formatted }, { headers: CACHE_HEADERS });
      }
    }
  } catch (err) {
    console.error('[GET /api/events] DB query error:', err);
  }

  // Fallback to single source-of-truth seed events when DB is empty
  const sanitizedFallback = EVENTS_DATA.map((e: any) => {
    const cleanPrize = formatPrize(e.prizePool || e.prize);
    return {
      ...e,
      prize: cleanPrize,
      prizePool: cleanPrize,
    };
  });
  return NextResponse.json({ success: true, data: sanitizedFallback }, { headers: CACHE_HEADERS });
}



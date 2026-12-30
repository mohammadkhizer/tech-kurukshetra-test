import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { EVENTS_DATA } from '@/data/events';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=180, stale-while-revalidate=360',
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const limitResult = await checkRateLimit(req, 'public_read', RATE_LIMITS.publicRead.max, RATE_LIMITS.publicRead.windowMs);
  if (!limitResult.success) return rateLimitResponse(limitResult);
  const { slug } = await params;

  try {
    const conn = await dbConnect();
    if (conn) {
      const event = await Event.findOne({ slug }).lean();
      if (event) {
        return NextResponse.json(
          {
            success: true,
            data: {
              ...event,
              id: (event as any)._id ? (event as any)._id.toString() : event.slug,
            },
          },
          { headers: CACHE_HEADERS }
        );
      }
    }
  } catch (err) {
    console.error('[GET /api/events/[slug]] DB Error:', err);
  }

  // Fallback to single source-of-truth EVENTS_DATA array
  const fallback = EVENTS_DATA.find((e) => e.slug === slug || e.id === slug);
  if (fallback) {
    return NextResponse.json(
      {
        success: true,
        data: fallback,
      },
      { headers: CACHE_HEADERS }
    );
  }

  return NextResponse.json({ success: false, message: 'Event not found' }, { status: 404 });
}


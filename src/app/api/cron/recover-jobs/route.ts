import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { recoverPendingJobs } from '@/lib/queue-processor';

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization') || '';

  if (!secret || !authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const actual = Buffer.from(authHeader, 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const recovered = await recoverPendingJobs();
    return NextResponse.json({ success: true, recovered });
  } catch (err) {
    console.error('[GET /api/cron/recover-jobs] Error:', err);
    return NextResponse.json({ success: false, message: 'Recovery failed' }, { status: 500 });
  }
}

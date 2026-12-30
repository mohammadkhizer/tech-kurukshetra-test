import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/admin-auth';
import { recoverPendingJobs } from '@/lib/queue-processor';

export async function POST() {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const recovered = await recoverPendingJobs();
    return NextResponse.json({ success: true, recovered });
  } catch (err) {
    console.error('[POST /api/admin/jobs/recover] Error:', err);
    return NextResponse.json({ success: false, message: 'Recovery failed' }, { status: 500 });
  }
}


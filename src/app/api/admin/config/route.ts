import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { dbConnect } from '@/lib/mongodb';
import SiteConfig from '@/lib/models/SiteConfig';
import { verifyAdminAuth } from '@/lib/admin-auth';

const SiteConfigUpdateSchema = z.object({
  eventDate: z.string().trim().max(64).optional(),
  registrationDeadline: z.string().trim().max(64).optional(),
});

export async function GET() {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  const conn = await dbConnect();
  if (!conn) {
    return NextResponse.json({ success: false, message: 'Database unavailable' }, { status: 500 });
  }
  const cfg = await SiteConfig.findOne({ key: 'global' }).lean();
  return NextResponse.json({ success: true, data: cfg || { key: 'global', eventDate: '' } });
}

export async function PUT(req: NextRequest) {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  try {
    const raw = await req.json();
    const parsed = SiteConfigUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: 'Invalid config payload' }, { status: 400 });
    }
    const conn = await dbConnect();
    if (!conn) {
      return NextResponse.json({ success: false, message: 'Database unavailable' }, { status: 500 });
    }
    const updated = await SiteConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: parsed.data },
      { upsert: true, new: true }
    ).lean();
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error('[PUT /api/admin/config] Error:', err);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}


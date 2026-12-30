import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/mongodb';
import Registration from '@/lib/models/Registration';
import AdminAuditLog from '@/lib/models/AdminAuditLog';
import { verifyAdminAuth, getAdminActor } from '@/lib/admin-auth';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('reissue_token'),
    reason: z.string().trim().max(300).optional().default(''),
  }),
  z.object({
    action: z.literal('correct_utr'),
    utrNumber: z.string().trim().regex(/^\d{12}$/, 'UTR must be a 12-digit number.'),
    paymentStatus: z
      .enum(['pending_verification', 'completed', 'rejected'])
      .optional(),
    reason: z.string().trim().max(300).optional().default(''),
  }),
]);

function maskUtr(utr?: string): string {
  if (!utr || utr.length < 4) return 'none';
  return `****${utr.slice(-4)}`;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const rawBody = await req.json();
    const parsed = ActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        { success: false, message: issue?.message || 'Invalid request payload.' },
        { status: 400 }
      );
    }

    const conn = await dbConnect();
    if (!conn) {
      return NextResponse.json({ success: false, message: 'Database unavailable' }, { status: 503 });
    }

    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const query = isObjectId ? { $or: [{ _id: id }, { orderId: id }] } : { orderId: id };

    const reg = await Registration.findOne(query).lean() as {
      _id?: unknown;
      orderId?: string;
      utrNumber?: string;
      paymentStatus?: string;
    } | null;

    if (!reg) {
      return NextResponse.json({ success: false, message: 'Registration not found' }, { status: 404 });
    }

    const actor = (await getAdminActor()) || 'admin';
    const orderId = reg.orderId || String(reg._id);

    if (parsed.data.action === 'reissue_token') {
      const rawPaymentToken = crypto.randomBytes(32).toString('hex');
      const paymentTokenHash = crypto.createHash('sha256').update(rawPaymentToken).digest('hex');
      const paymentTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await Registration.findOneAndUpdate(query, {
        $set: { paymentTokenHash, paymentTokenExpiresAt },
      });

      await AdminAuditLog.create({
        action: 'reissue_payment_token',
        orderId,
        actor,
        reason: parsed.data.reason,
        meta: {
          previousStatus: reg.paymentStatus || 'pending',
          expiresAt: paymentTokenExpiresAt.toISOString(),
        },
      });

      return NextResponse.json({
        success: true,
        paymentToken: rawPaymentToken,
        expiresAt: paymentTokenExpiresAt.toISOString(),
      });
    }

    // action === 'correct_utr'
    const { utrNumber, paymentStatus, reason } = parsed.data;
    const dup = await Registration.findOne({ utrNumber }).lean() as {
      _id?: unknown;
      orderId?: string;
    } | null;
    if (dup && dup.orderId !== reg.orderId && String(dup._id) !== String(reg._id)) {
      return NextResponse.json(
        { success: false, message: 'This UTR number is already assigned to another registration.' },
        { status: 409 }
      );
    }

    const nextStatus = paymentStatus || reg.paymentStatus || 'pending_verification';
    await Registration.findOneAndUpdate(query, {
      $set: { utrNumber, paymentStatus: nextStatus },
      $unset: { paymentTokenHash: '', paymentTokenExpiresAt: '' },
    });

    await AdminAuditLog.create({
      action: 'correct_utr',
      orderId,
      actor,
      reason,
      meta: {
        previousUtr: maskUtr(reg.utrNumber),
        newUtr: maskUtr(utrNumber),
        previousStatus: reg.paymentStatus || 'pending',
        newStatus: nextStatus,
      },
    });

    return NextResponse.json({
      success: true,
      orderId,
      paymentStatus: nextStatus,
      utrMasked: maskUtr(utrNumber),
    });
  } catch (err) {
    console.error('[POST /api/admin/registrations/[id]/payment] Error:', err);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}


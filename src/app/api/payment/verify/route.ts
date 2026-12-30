import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/mongodb';
import Registration from '@/lib/models/Registration';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

const PaymentVerifySchema = z.object({
  utrNumber: z
    .string()
    .trim()
    .regex(/^\d{12}$/, 'Invalid UTR number. Must be a 12-digit number found in your UPI app.'),
  registrationId: z.string().trim().min(1, 'Registration ID is missing.').max(100),
  paymentToken: z.string().trim().min(1, 'Payment token is required.').max(256),
});

export async function POST(req: NextRequest) {
  const limitResult = await checkRateLimit(
    req,
    'payment_verify',
    RATE_LIMITS.registrationPayment.max,
    RATE_LIMITS.registrationPayment.windowMs
  );
  if (!limitResult.success) {
    return rateLimitResponse(limitResult);
  }

  try {
    const rawBody = await req.json();
    const parsed = PaymentVerifySchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        { success: false, message: issue?.message || 'Invalid payment payload.' },
        { status: 400 }
      );
    }

    const { utrNumber, registrationId, paymentToken } = parsed.data;

    const conn = await dbConnect();
    if (!conn) {
      return NextResponse.json(
        { success: false, message: 'Database unavailable. Cannot record payment.' },
        { status: 503 }
      );
    }

    // Reject duplicate UTRs across registrations
    const existingUtr = await Registration.findOne({ utrNumber }).lean() as {
      orderId?: string;
      _id?: unknown;
    } | null;
    if (existingUtr && existingUtr.orderId !== registrationId && String(existingUtr._id) !== registrationId) {
      return NextResponse.json(
        { success: false, message: 'This UTR number has already been submitted for another registration.' },
        { status: 409 }
      );
    }

    const isObjectId = mongoose.Types.ObjectId.isValid(registrationId);
    const query = isObjectId
      ? { $or: [{ _id: registrationId }, { orderId: registrationId }] }
      : { orderId: registrationId };

    const existingReg = await Registration.findOne(query)
      .select('+paymentTokenHash')
      .lean() as {
      paymentStatus?: string;
      paymentTokenHash?: string;
      paymentTokenExpiresAt?: Date | string;
    } | null;

    if (!existingReg) {
      return NextResponse.json(
        { success: false, message: 'Registration record not found.' },
        { status: 404 }
      );
    }

    if (existingReg.paymentStatus === 'completed') {
      return NextResponse.json(
        { success: false, message: 'Payment is already verified for this registration.' },
        { status: 409 }
      );
    }

    if (!existingReg.paymentTokenHash || !existingReg.paymentTokenExpiresAt) {
      return NextResponse.json(
        { success: false, message: 'No active payment token for this registration.' },
        { status: 403 }
      );
    }

    if (new Date(existingReg.paymentTokenExpiresAt).getTime() <= Date.now()) {
      return NextResponse.json(
        { success: false, message: 'Payment token has expired.' },
        { status: 403 }
      );
    }

    const incomingHash = crypto.createHash('sha256').update(paymentToken).digest('hex');
    const expectedBuf = Buffer.from(existingReg.paymentTokenHash, 'hex');
    const actualBuf = Buffer.from(incomingHash, 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return NextResponse.json(
        { success: false, message: 'Invalid payment token.' },
        { status: 403 }
      );
    }

    // Store as pending_verification and consume single-use token
    await Registration.findOneAndUpdate(
      query,
      {
        $set: { utrNumber, paymentStatus: 'pending_verification' },
        $unset: { paymentTokenHash: '', paymentTokenExpiresAt: '' },
      },
      { new: true }
    ).lean();

    return NextResponse.json({
      success: true,
      status: 'pending_verification',
      message: 'UTR recorded. Payment is pending admin verification against bank statement.',
    });
  } catch (err) {
    console.error('[POST /api/payment/verify]', err);
    return NextResponse.json(
      { success: false, message: 'Server error. Please try again.' },
      { status: 500 }
    );
  }
}

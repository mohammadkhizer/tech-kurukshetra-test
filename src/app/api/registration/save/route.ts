import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import Registration from '@/lib/models/Registration';
import { sanitizeString } from '@/lib/sanitizer';
import { RegistrationSaveSchema } from '@/lib/schemas';
import { enqueueJob } from '@/lib/queue-processor';
import { checkRateLimit, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit';

// In-memory fallback if MongoDB connection is unavailable
const fallbackRegistrations: any[] = [];

export async function POST(req: NextRequest) {
  const limitResult = await checkRateLimit(
    req,
    'registration_save',
    RATE_LIMITS.registrationPayment.max,
    RATE_LIMITS.registrationPayment.windowMs
  );
  if (!limitResult.success) {
    return rateLimitResponse(limitResult);
  }
  try {
    const rawBody = await req.json();
    const parsed = RegistrationSaveSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      // If honeypot is filled by bot, silently return 200 to block spam
      if (issue?.path[0] === 'hp') {
        return NextResponse.json({ success: true });
      }
      return NextResponse.json(
        { success: false, message: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid request payload.' },
        { status: 400 }
      );
    }

    const { orderId, name, email, phone, college, mode, teamName, teamSize, eventSlug, players, rawPayload } = parsed.data;

    const rawPaymentToken = crypto.randomBytes(32).toString('hex');
    const paymentTokenHash = crypto.createHash('sha256').update(rawPaymentToken).digest('hex');
    const paymentTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000);

    const payload = {
      orderId:       sanitizeString(orderId),
      name:          sanitizeString(name),
      email:         sanitizeString(email),
      phone:         sanitizeString(phone),
      college:       sanitizeString(college),
      mode,
      teamName:      sanitizeString(teamName),
      teamSize:      sanitizeString(teamSize),
      eventSlug:     sanitizeString(eventSlug),
      // Never trust client-supplied paymentStatus; always start as pending
      paymentStatus: 'pending',
      paymentTokenHash,
      paymentTokenExpiresAt,
      rawPayload:    rawPayload || { players, eventSlug, mode, teamName, registeredAt: new Date().toISOString() },
    };

    // 1. Save directly & synchronously to DB (Registration collection)
    let saved: any;
    const conn = await dbConnect();
    if (conn) {
      saved = await Registration.findOneAndUpdate(
        { orderId: payload.orderId },
        { $set: payload },
        { upsert: true, returnDocument: 'after' }
      ).lean();
      if (saved && 'paymentTokenHash' in saved) {
        delete saved.paymentTokenHash;
      }
    } else {
      // Fallback in-memory persistence
      const idx = fallbackRegistrations.findIndex((r) => r.orderId === payload.orderId);
      const { paymentTokenHash: _omit, ...publicPayload } = payload;
      const record = { ...publicPayload, id: `fb_${Date.now()}`, createdAt: new Date().toISOString() };
      if (idx >= 0) fallbackRegistrations[idx] = record;
      else fallbackRegistrations.push(record);
      saved = record;
    }

    // 2. Queue background async tasks (Google Sheets sync & Email confirmation) without blocking response
    enqueueJob('SHEETS_SYNC', payload);
    enqueueJob('CONFIRMATION_EMAIL', payload);

    // 3. Return immediate success response to user (including one-time paymentToken)
    return NextResponse.json({ success: true, data: saved, paymentToken: rawPaymentToken, fallback: !conn });
  } catch (err: any) {
    console.error('[POST /api/registration/save]', err);
    return NextResponse.json(
      { success: false, message: 'Server error. Please try again.' },
      { status: 500 }
    );
  }
}

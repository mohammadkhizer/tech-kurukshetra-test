import 'server-only';
import { after } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import BackgroundJob from '@/lib/models/BackgroundJob';
import { sanitizeSheetCell } from '@/lib/sanitizer';
/**
 * Non-Blocking Async Queue Processor
 * Handles background tasks (Google Sheets sync, confirmation emails) asynchronously
 * without delaying or blocking user HTTP responses.
 */

export interface QueueJob {
  id: string;
  type: 'SHEETS_SYNC' | 'CONFIRMATION_EMAIL' | 'NOTIFICATION_EMAIL' | 'FEEDBACK_NOTIFICATION';
  payload: Record<string, any>;
  attempts: number;
  maxRetries: number;
  createdAt: string;
}

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 1000;

// In-memory audit log of failed queue jobs
const failedJobsStore: QueueJob[] = [];

/**
 * Enqueues a job for background processing.
 * Executes asynchronously using non-blocking execution so the caller (HTTP handler)
 * receives an immediate response.
 */
export function enqueueJob(
  type: QueueJob['type'],
  payload: Record<string, any>,
  maxRetries = MAX_RETRIES
): void {
  const job: QueueJob = {
    id: `job_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type,
    payload,
    attempts: 0,
    maxRetries,
    createdAt: new Date().toISOString(),
  };

  const run = async () => {
    try {
      const conn = await dbConnect();
      if (conn) {
        await BackgroundJob.findOneAndUpdate(
          { jobId: job.id },
          { $setOnInsert: { jobId: job.id, type: job.type, payload: job.payload, status: 'pending', attempts: 0, maxRetries: job.maxRetries } },
          { upsert: true }
        );
      }
    } catch {
      // Non-fatal if DB unavailable during enqueue
    }
    await processJob(job);
  };

  // Use Next.js after() so serverless platforms keep the invocation alive until completion
  try {
    after(run);
  } catch {
    // Fallback outside Next.js request context
    setImmediate(() => {
      void run();
    });
  }
}

export async function recoverPendingJobs(limit = 20): Promise<number> {
  const conn = await dbConnect();
  if (!conn) return 0;

  const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
  const candidates = await BackgroundJob.find({
    status: { $in: ['pending', 'failed'] },
    $expr: { $lt: ['$attempts', '$maxRetries'] },
    $or: [{ lockedAt: null }, { lockedAt: { $exists: false } }, { lockedAt: { $lt: staleBefore } }],
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean();

  let recovered = 0;
  for (const doc of candidates as any[]) {
    // Atomically claim the job so concurrent recovery runs cannot duplicate it
    const claimed = await BackgroundJob.findOneAndUpdate(
      {
        jobId: doc.jobId,
        status: { $in: ['pending', 'failed'] },
        $or: [{ lockedAt: null }, { lockedAt: { $exists: false } }, { lockedAt: { $lt: staleBefore } }],
      },
      { $set: { lockedAt: new Date() } },
      { new: true }
    ).lean() as any;

    if (!claimed) continue;

    const ok = await processJob({
      id: claimed.jobId,
      type: claimed.type,
      payload: { ...(claimed.payload || {}), __jobId: claimed.jobId },
      attempts: claimed.attempts || 0,
      maxRetries: claimed.maxRetries || MAX_RETRIES,
      createdAt: claimed.createdAt ? new Date(claimed.createdAt).toISOString() : new Date().toISOString(),
    });
    if (ok) recovered += 1;
  }
  return recovered;
}

async function processJob(job: QueueJob): Promise<boolean> {
  job.attempts += 1;

  try {
    switch (job.type) {
      case 'SHEETS_SYNC':
        await syncToGoogleSheets(job.payload);
        console.log(`[QueueProcessor] Job ${job.id} (SHEETS_SYNC) succeeded on attempt ${job.attempts}.`);
        break;

      case 'CONFIRMATION_EMAIL':
        await sendConfirmationEmail(job.payload);
        console.log(`[QueueProcessor] Job ${job.id} (CONFIRMATION_EMAIL) succeeded on attempt ${job.attempts}.`);
        break;

      case 'NOTIFICATION_EMAIL':
        await sendNotificationEmail(job.payload);
        console.log(`[QueueProcessor] Job ${job.id} (NOTIFICATION_EMAIL) succeeded on attempt ${job.attempts}.`);
        break;

      case 'FEEDBACK_NOTIFICATION':
        await sendFeedbackNotificationEmail(job.payload);
        console.log(`[QueueProcessor] Job ${job.id} (FEEDBACK_NOTIFICATION) succeeded on attempt ${job.attempts}.`);
        break;

      default:
        console.warn(`[QueueProcessor] Unknown job type: ${(job as any).type}`);
    }

    try {
      const conn = await dbConnect();
      if (conn) {
        await BackgroundJob.findOneAndUpdate(
          { jobId: job.id },
          { $set: { status: 'completed', attempts: job.attempts, lockedAt: null } }
        );
      }
    } catch {
      // Non-fatal status update failure
    }
    return true;
  } catch (err: any) {
    console.error(
      `[QueueProcessor] Job ${job.id} (${job.type}) failed attempt ${job.attempts}/${job.maxRetries}:`,
      err?.message || err
    );

    if (job.attempts < job.maxRetries) {
      const backoffMs = INITIAL_BACKOFF_MS * Math.pow(3, job.attempts - 1);
      console.log(`[QueueProcessor] Retrying job ${job.id} in ${backoffMs}ms...`);
      setTimeout(() => processJob(job), backoffMs);
    } else {
      console.error(
        `[QueueProcessor] EXHAUSTED RETRIES for job ${job.id} (${job.type}). Persisting to BackgroundJob.`
      );
      failedJobsStore.push(job);
      try {
        const conn = await dbConnect();
        if (conn) {
          await BackgroundJob.findOneAndUpdate(
            { jobId: job.id },
            {
              $set: {
                type: job.type,
                payload: job.payload,
                status: 'failed',
                attempts: job.attempts,
                maxRetries: job.maxRetries,
                lockedAt: null,
                lastError: String(err?.message || err),
              },
            },
            { upsert: true }
          );
        }
      } catch (dbErr) {
        console.error('[QueueProcessor] Failed to persist dead-letter job:', dbErr);
      }
    }
    return false;
  }
}

/**
 * Worker helper to post registration data to Google Apps Script
 */
async function syncToGoogleSheets(payload: Record<string, any>): Promise<void> {
  const scriptUrl = process.env.GOOGLE_SCRIPT_URL;
  if (!scriptUrl) {
    console.log('[QueueProcessor] Google Script URL not configured. Skipping external Sheets sync.');
    return;
  }

  const mappedPayload = {
    'JOB ID': sanitizeSheetCell(payload.__jobId || ''),
    'ORDER ID': sanitizeSheetCell(payload.orderId || ''),
    'NAME': sanitizeSheetCell(payload.name || ''),
    'EMAIL': sanitizeSheetCell(payload.email || ''),
    'MOBILE NO.': sanitizeSheetCell(payload.phone || ''),
    'INSTITUTION NAME': sanitizeSheetCell(payload.college || ''),
    'BRACH & SEM': sanitizeSheetCell(payload.rawPayload?.course || payload.rawPayload?.yearOfStudy || ''),
    'EVENT NAME': sanitizeSheetCell(payload.eventSlug || ''),
    'CATEGORY': sanitizeSheetCell(payload.rawPayload?.eventCategory || 'TECH'),
    'TEAM NAME': sanitizeSheetCell(payload.teamName || ''),
    'TEAM MEMBERS': sanitizeSheetCell(JSON.stringify(payload.rawPayload?.players || [])),
    'AMOUNT': payload.rawPayload?.amount || 0,
    'STATUS': sanitizeSheetCell(payload.paymentStatus || 'pending'),
    'UTR': sanitizeSheetCell(payload.utrNumber || payload.orderId || ''),
    'DATE & TIME': new Date().toISOString(),
  };

  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(mappedPayload),
  });

  if (!response.ok) {
    throw new Error(`Google Apps Script HTTP error ${response.status}: ${response.statusText}`);
  }
}

import { sendContactAdminNotification, sendRegistrationAdminNotification, sendFeedbackAdminNotification } from './email-service';

/**
 * Worker helper for sending registration admin notification email
 */
async function sendConfirmationEmail(payload: Record<string, any>): Promise<void> {
  await sendRegistrationAdminNotification(payload as any);
}

/**
 * Worker helper for sending contact form admin notification email
 */
async function sendNotificationEmail(payload: Record<string, any>): Promise<void> {
  await sendContactAdminNotification(payload as any);
}

/**
 * Worker helper for sending feedback form admin notification email
 */
async function sendFeedbackNotificationEmail(payload: Record<string, any>): Promise<void> {
  await sendFeedbackAdminNotification(payload as any);
}

/**
 * Get audit list of failed jobs for admin review
 */
export function getFailedQueueJobs(): QueueJob[] {
  return [...failedJobsStore];
}

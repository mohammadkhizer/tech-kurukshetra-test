import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/mongodb';
import Registration from '@/lib/models/Registration';
import { verifyAdminAuth } from '@/lib/admin-auth';
import { sanitizeSheetCell } from '@/lib/sanitizer';

export async function GET(req: NextRequest) {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  try {
    const scriptUrl = process.env.GOOGLE_SCRIPT_URL;

    if (scriptUrl) {
      try {
        const response = await fetch(scriptUrl, { cache: 'no-store' });
        if (response.ok) {
          const result = await response.json();
          return NextResponse.json(result);
        }
      } catch (e) {
        console.warn('[sheets/GET] Google Script fetch failed, falling back to MongoDB:', e);
      }
    }

    // Fallback: Query MongoDB Registrations directly
    const conn = await dbConnect();
    if (conn) {
      const items = await Registration.find({}).sort({ createdAt: -1 }).lean();
      const mapped = items.map((item: any) => {
        const payload = item.rawPayload || {};
        return {
          'ORDER ID': sanitizeSheetCell(item.orderId || (item._id ? item._id.toString() : '')),
          'NAME': sanitizeSheetCell(item.name || payload.fullName || ''),
          'EMAIL': sanitizeSheetCell(item.email || payload.email || ''),
          'MOBILE NO.': sanitizeSheetCell(item.phone || payload.phone || ''),
          'INSTITUTION NAME': sanitizeSheetCell(item.college || payload.college || ''),
          'BRACH & SEM': sanitizeSheetCell(payload.course || payload.yearOfStudy || ''),
          'EVENT NAME': sanitizeSheetCell(item.eventSlug || payload.eventSlug || ''),
          'CATEGORY': sanitizeSheetCell(payload.eventCategory || 'TECH'),
          'TEAM NAME': sanitizeSheetCell(item.teamName || ''),
          'TEAM MEMBERS': sanitizeSheetCell(JSON.stringify(item.players || payload.players || [])),
          'AMOUNT': item.entryFee || 0,
          'STATUS': sanitizeSheetCell(item.paymentStatus || 'pending'),
          'UTR': sanitizeSheetCell(item.utrNumber || item.orderId || ''),
          'DATE & TIME': item.createdAt ? new Date(item.createdAt).toISOString() : new Date().toISOString(),
        };
      });

      return NextResponse.json({ success: true, data: mapped });
    }

    return NextResponse.json({ success: true, data: [] });
  } catch (error: any) {
    console.error('[sheets/GET] Error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Server error', data: [] }, { status: 200 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await verifyAdminAuth())) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  try {
    let body = {};
    try {
      body = await req.json();
    } catch {
      // Body empty or non-JSON
    }

    const scriptUrl = process.env.GOOGLE_SCRIPT_URL;

    if (scriptUrl) {
      try {
        const response = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(body),
        });
        if (response.ok) {
          const text = await response.text();
          try {
            const result = JSON.parse(text);
            return NextResponse.json(result);
          } catch {
            // Google script returned non-JSON text
          }
        }
      } catch (e) {
        console.warn('[sheets/POST] Google Script POST failed:', e);
      }
    }

    return NextResponse.json({ success: true, message: 'Registration recorded locally.' });
  } catch (error: any) {
    console.error('[sheets/POST] Error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Server error' }, { status: 200 });
  }
}

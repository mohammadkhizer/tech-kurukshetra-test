import { NextRequest, NextResponse } from 'next/server';

export async function POST(_req: NextRequest) {
  return NextResponse.json(
    { success: false, message: 'Public admin signup is disabled.' },
    { status: 403 }
  );
}

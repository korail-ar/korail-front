import { NextResponse, type NextRequest } from 'next/server';

import { isAdmin } from '@/lib/server/recognitionAuth';
import { listCollected } from '@/lib/server/recognitionStore';

export async function GET(request: NextRequest) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ records: await listCollected() }, { headers: { 'Cache-Control': 'no-store' } });
}

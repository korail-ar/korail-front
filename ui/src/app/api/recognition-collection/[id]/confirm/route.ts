import { NextResponse, type NextRequest } from 'next/server';

import { sameOrigin } from '@/lib/server/recognitionAuth';
import { confirmCollected } from '@/lib/server/recognitionStore';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Origin mismatch' }, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('token' in body) || !('facilityId' in body)
      || typeof body.token !== 'string' || !Number.isInteger(body.facilityId)) {
    return NextResponse.json({ error: 'Invalid confirmation' }, { status: 400 });
  }
  const { id } = await context.params;
  const result = await confirmCollected(id, body.token, body.facilityId as number);
  return NextResponse.json({ ok: result }, { status: result ? 200 : 404 });
}

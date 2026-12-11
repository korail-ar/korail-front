import { NextResponse, type NextRequest } from 'next/server';

import { isAdmin, sameOrigin } from '@/lib/server/recognitionAuth';
import { reviewCollected } from '@/lib/server/recognitionStore';

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isAdmin(request) || !sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('reviewStatus' in body) || !('facilityId' in body)) {
    return NextResponse.json({ error: 'Invalid review' }, { status: 400 });
  }
  const data = body;
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(String(data.reviewStatus))
      || (data.facilityId !== null && !Number.isInteger(data.facilityId))) {
    return NextResponse.json({ error: 'Invalid review' }, { status: 400 });
  }
  const updated = await reviewCollected(id, data.facilityId as number | null,
    data.reviewStatus as 'PENDING' | 'APPROVED' | 'REJECTED');
  if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ record: updated });
}

import { NextResponse, type NextRequest } from 'next/server';

import { isAdmin } from '@/lib/server/recognitionAuth';
import { readCollectedImage } from '@/lib/server/recognitionStore';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isAdmin(request)) return new NextResponse(null, { status: 401 });
  const { id } = await context.params;
  const image = await readCollectedImage(id);
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(image), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}

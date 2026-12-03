import { NextResponse, type NextRequest } from 'next/server';

import { createClovaHandler } from '@/lib/station/clovaAdapter.mjs';

const clova = createClovaHandler();

export async function GET() {
  return NextResponse.json({ clova: clova.status() });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ ok: false, message: '허용되지 않은 요청입니다.' }, { status: 403 });
  }
  if (Number(request.headers.get('content-length') ?? 0) > 6 * 1024 * 1024) {
    return NextResponse.json({ ok: false, message: '이미지가 너무 큽니다.' }, { status: 413 });
  }
  const input: unknown = await request.json().catch(() => null);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const result = await clova.handle({ ip, origin: origin ?? '', input }) as {
    status: number; body: Record<string, unknown>;
  };
  return NextResponse.json(result.body, { status: result.status });
}

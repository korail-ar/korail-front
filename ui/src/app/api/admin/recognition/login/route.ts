import { NextResponse, type NextRequest } from 'next/server';

import { adminConfigured, COOKIE, MAX_AGE, sameOrigin, sessionValue, validPassword } from '@/lib/server/recognitionAuth';

const attempts = new Map<string, number[]>();

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Origin mismatch' }, { status: 403 });
  if (!adminConfigured()) return NextResponse.json({ error: '관리자 암호가 설정되지 않았습니다.' }, { status: 503 });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown';
  const now = Date.now();
  const recent = (attempts.get(ip) ?? []).filter((time) => now - time < 15 * 60 * 1000);
  if (recent.length >= 5) return NextResponse.json({ error: '잠시 후 다시 시도해 주세요.' }, { status: 429 });
  const body: unknown = await request.json().catch(() => null);
  const supplied = typeof body === 'object' && body && 'password' in body ? String(body.password) : '';
  if (!validPassword(supplied)) {
    attempts.set(ip, [...recent, now]);
    return NextResponse.json({ error: '암호가 올바르지 않습니다.' }, { status: 401 });
  }
  attempts.delete(ip);
  const response = NextResponse.json({ ok: true });
  const localHttp = ['localhost', '127.0.0.1'].includes(request.nextUrl.hostname);
  response.cookies.set(COOKIE, sessionValue(), { httpOnly: true, sameSite: 'strict', secure: !localHttp, path: '/', maxAge: MAX_AGE });
  return response;
}

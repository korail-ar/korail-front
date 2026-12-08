import { NextResponse, type NextRequest } from 'next/server';

import { saveCollected, storageEnabled } from '@/lib/server/recognitionStore';
import { sameOrigin } from '@/lib/server/recognitionAuth';

const recent = new Map<string, number[]>();

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Origin mismatch' }, { status: 403 });
  if (!storageEnabled()) return NextResponse.json({ error: 'Storage unavailable' }, { status: 503 });
  if (Number(request.headers.get('content-length') ?? 0) > 5 * 1024 * 1024) {
    return NextResponse.json({ error: 'Too large' }, { status: 413 });
  }
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown';
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((time) => now - time < 60 * 60 * 1000);
  if (times.length >= 600) return NextResponse.json({ error: 'Rate limited' }, { status: 429 });
  times.push(now);
  recent.set(ip, times);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('consent' in body) || body.consent !== true || !('image' in body)
      || typeof body.image !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(body.image)) {
    return NextResponse.json({ error: 'Invalid or unconsented sample' }, { status: 400 });
  }
  const data = body as Record<string, unknown>;
  const status = data.status === 'SUCCESS' ? 'SUCCESS' : 'FAILURE';
  const engine = data.engine === 'ORB' ? 'ORB' : 'OCR';
  const fields = Array.isArray(data.fields) ? data.fields.filter((field): field is { text: string; vertices: { x: number; y: number }[] } =>
    Boolean(field && typeof field === 'object' && typeof field.text === 'string' && Array.isArray(field.vertices)
      && field.vertices.length >= 4 && field.vertices.every((point: { x: unknown; y: unknown }) =>
        Number.isFinite(point.x) && Number.isFinite(point.y)))) : [];
  try {
    const saved = await saveCollected({
      image: data.image as string, status, fields, engine,
      candidateIds: Array.isArray(data.candidateIds) ? data.candidateIds.filter((id): id is number => Number.isInteger(id)) : [],
      text: typeof data.text === 'string' ? data.text : '',
      confidence: typeof data.confidence === 'number' && Number.isFinite(data.confidence) ? data.confidence : null,
      error: typeof data.error === 'string' ? data.error : null,
      orbStatus: engine === 'ORB' && typeof data.orbStatus === 'string' ? data.orbStatus.slice(0, 40) : null,
      orbElapsedMs: engine === 'ORB' && typeof data.orbElapsedMs === 'number' && Number.isFinite(data.orbElapsedMs)
        ? data.orbElapsedMs : null,
      orbCandidateHash: engine === 'ORB' && typeof data.orbCandidateHash === 'string' && /^[a-f0-9]{64}$/.test(data.orbCandidateHash)
        ? data.orbCandidateHash : null,
      ocrUpstreamMs: engine === 'OCR' && typeof data.ocrUpstreamMs === 'number' && Number.isFinite(data.ocrUpstreamMs)
        ? data.ocrUpstreamMs : null,
    });
    return NextResponse.json({ ok: true, id: saved.record.id, confirmationToken: saved.confirmationToken,
      imageStored: saved.record.imageStored }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Collection failed' }, { status: 500 });
  }
}

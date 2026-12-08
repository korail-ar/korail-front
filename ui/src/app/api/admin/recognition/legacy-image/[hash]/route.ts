import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { NextResponse, type NextRequest } from 'next/server';

import { isAdmin } from '@/lib/server/recognitionAuth';
import index from '../../../../../../../public/landmarks/orb-index.json';

export async function GET(request: NextRequest, context: { params: Promise<{ hash: string }> }) {
  if (!isAdmin(request)) return new NextResponse(null, { status: 401 });
  const { hash } = await context.params;
  if (!/^[a-f0-9]{64}$/.test(hash)) return new NextResponse(null, { status: 404 });
  const entry = index.images.find((image) => image.sha256 === hash);
  const file = entry?.files[0];
  const archive = path.resolve(/* turbopackIgnore: true */ process.env.RECOGNITION_LEGACY_ZIP ?? path.join(process.cwd(), '../../../daejeon_selected_frames.zip'));
  if (!file || !existsSync(archive)) return new NextResponse(null, { status: 404 });
  const code = 'import sys,zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))';
  const result = spawnSync('python', ['-c', code, archive, file], { maxBuffer: 4 * 1024 * 1024, timeout: 5000 });
  if (result.status !== 0 || !result.stdout.length) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(result.stdout), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}

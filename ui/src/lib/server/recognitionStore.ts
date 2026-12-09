import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

import { STATION } from '@/lib/station/data';

export interface CollectedRecognition {
  id: string;
  createdAt: string;
  status: 'SUCCESS' | 'FAILURE';
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  candidateIds: number[];
  facilityId: number | null;
  recognizedText: string;
  confidence: number | null;
  error: string | null;
  imageStored: boolean;
  imageRefId: string | null;
  imageSha256: string | null;
  imageDhash: string | null;
  duplicateOf: string | null;
  privacyStatus: 'TEXT_REGIONS_ONLY' | 'PIXELATED_PREVIEW' | 'NO_SAFE_IMAGE';
  source: 'CAMERA_OCR' | 'CAMERA_ORB';
  engine: 'OCR' | 'ORB';
  orbStatus: string | null;
  orbElapsedMs: number | null;
  ocrUpstreamMs: number | null;
  orbCandidateHash: string | null;
  consentGranted: boolean;
  confirmedByUser: boolean;
  confirmationTokenHash: string;
}

const root = path.resolve(/* turbopackIgnore: true */ process.env.RECOGNITION_STORAGE_DIR ?? path.join(process.cwd(), '.local/recognition'));
const recordsDir = path.join(root, 'records');
const imagesDir = path.join(root, 'images');
const supabaseUrl = () => process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseEnabled = () => Boolean(supabaseUrl() &&
  (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY));
const bucketName = 'recognition-private';
const recordPath = (id: string) => `records/${id}.json`;
const imagePath = (id: string) => `images/${id}.webp`;
const knownIds = new Set(STATION.places.map((place) => place.id));

function privateStorage() {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase storage is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    .storage.from(bucketName);
}

async function readObject(pathname: string) {
  const { data, error } = await privateStorage().download(pathname);
  if (error) {
    if (error.statusCode === '404') return null;
    throw error;
  }
  return Buffer.from(await data.arrayBuffer());
}

async function loadRecord(id: string) {
  if (supabaseEnabled()) {
    const body = await readObject(recordPath(id));
    return body ? JSON.parse(body.toString('utf8')) as CollectedRecognition : null;
  }
  const body = await readFile(path.join(recordsDir, `${id}.json`), 'utf8').catch(() => null);
  return body ? JSON.parse(body) as CollectedRecognition : null;
}

async function writeRecord(record: CollectedRecognition, update = false) {
  if (supabaseEnabled()) {
    // ponytail: Storage 덮어쓰기는 동시 검수 충돌을 감지하지 못한다. 다중 관리자 운영 시 DB 행 버전으로 교체한다.
    const { error } = await privateStorage().upload(recordPath(record.id), JSON.stringify(record), {
      contentType: 'application/json', upsert: update, cacheControl: '0',
    });
    if (error) throw error;
    return;
  }
  await mkdir(recordsDir, { recursive: true });
  await writeFile(path.join(recordsDir, `${record.id}.json`), JSON.stringify(record, null, 2),
    update ? undefined : { flag: 'wx' });
}

async function writeImage(id: string, image: Buffer) {
  if (supabaseEnabled()) {
    const { error } = await privateStorage().upload(imagePath(id), image, { contentType: 'image/webp' });
    if (error) throw error;
    return;
  }
  await mkdir(imagesDir, { recursive: true });
  await writeFile(path.join(imagesDir, `${id}.webp`), image, { flag: 'wx' });
}

function redactPersonalText(value: string) {
  return value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[이메일 가림]')
    .replace(/(?:\+?\d[\s().-]?){8,}/g, '[번호 가림]');
}

export function storageEnabled() {
  return supabaseEnabled() || (!process.env.VERCEL &&
    (process.env.NODE_ENV !== 'production' || Boolean(process.env.RECOGNITION_STORAGE_DIR)));
}

export async function recognitionStorageStatus() {
  if (supabaseEnabled()) {
    try {
      const { error } = await privateStorage().list('records', { limit: 1 });
      if (error) throw error;
      return { mode: '비공개 Supabase Storage', writable: true, persistentVerified: false };
    } catch {
      return { mode: '비공개 Supabase Storage 연결 오류', writable: false, persistentVerified: false };
    }
  }
  const configured = Boolean(process.env.RECOGNITION_STORAGE_DIR);
  if (!storageEnabled()) return { mode: process.env.VERCEL ? '비공개 Supabase Storage 연결 필요' : '운영 저장소 미설정',
    writable: false, persistentVerified: false };
  try {
    await mkdir(root, { recursive: true });
    await access(root, constants.W_OK);
    return { mode: configured ? '지정한 비공개 경로' : '로컬 개발 경로', writable: true,
      persistentVerified: false };
  } catch {
    return { mode: configured ? '지정한 비공개 경로' : '로컬 개발 경로', writable: false,
      persistentVerified: false };
  }
}

export async function listCollected(): Promise<CollectedRecognition[]> {
  if (!storageEnabled()) return [];
  if (supabaseEnabled()) {
    const names: string[] = [];
    let offset = 0;
    let hasMore = true;
    // ponytail: 전체 기록을 훑는다. 수집량이 커지면 인덱스 DB와 페이지 단위 조회로 교체한다.
    while (hasMore) {
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await privateStorage().list('records', { limit: 100, offset });
      if (error) throw error;
      names.push(...data.filter((item) => /^[a-f0-9-]{36}\.json$/.test(item.name)).map((item) => item.name));
      offset += data.length;
      hasMore = data.length === 100;
    }
    const records = await Promise.all(names.map(async (name) => {
      const body = await readObject(`records/${name}`);
      return body ? JSON.parse(body.toString('utf8')) as CollectedRecognition : null;
    }));
    return records.filter((record): record is CollectedRecognition => Boolean(record))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const names = await readdir(recordsDir).catch(() => []);
  const records = await Promise.all(names.filter((name) => /^[a-f0-9-]+\.json$/.test(name)).map(async (name) => {
    try { return JSON.parse(await readFile(path.join(recordsDir, name), 'utf8')) as CollectedRecognition; }
    catch { return null; }
  }));
  return records.filter((record): record is CollectedRecognition => Boolean(record))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readCollectedImage(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !storageEnabled()) return null;
  const record = (await listCollected()).find((item) => item.id === id);
  const ref = record?.imageRefId ?? (record?.imageStored ? id : null);
  if (!ref || !/^[a-f0-9-]{36}$/.test(ref)) return null;
  if (supabaseEnabled()) return await readObject(imagePath(ref)) ?? readObject(`images/${ref}.jpg`);
  return readFile(path.join(imagesDir, `${ref}.webp`))
    .catch(() => readFile(path.join(imagesDir, `${ref}.jpg`)).catch(() => null));
}

/* eslint-disable no-bitwise -- perceptual image hashes operate on bits */
async function dhash(image: Buffer) {
  const { data } = await sharp(image).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let bits = 0n;
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) bits = (bits << 1n) | BigInt(data[y * 9 + x] > data[y * 9 + x + 1] ? 1 : 0);
  }
  const color = await sharp(image).resize(1, 1).removeAlpha().raw().toBuffer();
  const tint = (BigInt(color[0] >> 4) << 8n) | (BigInt(color[1] >> 4) << 4n) | BigInt(color[2] >> 4);
  return ((bits << 12n) | tint).toString(16).padStart(19, '0');
}

function distance(a: string, b: string) {
  let v = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (v) { count += Number(v & 1n); v >>= 1n; }
  return count;
}

export async function saveCollected(input: {
  image: string; status: 'SUCCESS' | 'FAILURE'; candidateIds: number[]; engine?: 'OCR' | 'ORB';
  text: string; confidence: number | null; error: string | null;
  fields: { text: string; vertices: { x: number; y: number }[] }[];
  orbStatus?: string | null; orbElapsedMs?: number | null; orbCandidateHash?: string | null;
  ocrUpstreamMs?: number | null;
}) {
  if (!storageEnabled()) throw new Error('Storage is not configured');
  const id = randomUUID();
  const confirmationToken = randomBytes(24).toString('hex');
  const candidateIds = [...new Set(input.candidateIds.filter((candidate) => knownIds.has(candidate)))].slice(0, 10);
  const record: CollectedRecognition = {
    id, createdAt: new Date().toISOString(), status: input.status, reviewStatus: 'PENDING',
    candidateIds, facilityId: null, recognizedText: redactPersonalText(input.text.slice(0, 8000)),
    confidence: input.confidence, error: input.error?.slice(0, 500) ?? null,
    imageStored: false, imageRefId: null, imageSha256: null, imageDhash: null, duplicateOf: null,
    privacyStatus: 'NO_SAFE_IMAGE', source: input.engine === 'ORB' ? 'CAMERA_ORB' : 'CAMERA_OCR',
    engine: input.engine === 'ORB' ? 'ORB' : 'OCR', orbStatus: input.orbStatus ?? null,
    orbElapsedMs: input.orbElapsedMs ?? null, orbCandidateHash: input.orbCandidateHash ?? null,
    ocrUpstreamMs: input.ocrUpstreamMs ?? null,
    consentGranted: false, confirmedByUser: false,
    confirmationTokenHash: createHash('sha256').update(confirmationToken).digest('hex'),
  };
  const original = Buffer.from(input.image, 'base64');
  const previous = await listCollected();
  let imageToStore: Buffer | null = null;
  if (original.length > 0 && original.length <= 3 * 1024 * 1024) {
    try {
    const meta = await sharp(original).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width < 32 || height < 32 || width * height > 2_000_000) throw new Error('Unsafe image dimensions');
    const boxes = input.fields.filter(({ text }) => !/(?:\d[\s-]?){7,}|@|주민등록|전화번호|휴대폰|이메일/i.test(text)).map(({ vertices }) => {
      const xs = vertices.map((point) => point.x);
      const ys = vertices.map((point) => point.y);
      const left = Math.max(0, Math.floor(Math.min(...xs)));
      const top = Math.max(0, Math.floor(Math.min(...ys)));
      const right = Math.min(width, Math.ceil(Math.max(...xs)));
      const bottom = Math.min(height, Math.ceil(Math.max(...ys)));
      return { left, top, width: right - left, height: bottom - top };
    }).filter((box) => box.width > 0 && box.height > 0 && box.width * box.height < width * height * 0.15);
    const hasSafeText = boxes.length > 0 && boxes.reduce((sum, box) => sum + box.width * box.height, 0) < width * height * 0.4;
    let masked: Buffer | null = null;
    if (hasSafeText) {
      const overlays = await Promise.all(boxes.map(async (box) => ({ input: await sharp(original).extract(box).toBuffer(), left: box.left, top: box.top })));
      masked = await sharp({ create: { width, height, channels: 3, background: '#111827' } })
        .composite(overlays).webp({ quality: 72 }).toBuffer();
      record.privacyStatus = 'TEXT_REGIONS_ONLY';
    } else {
      const tiny = await sharp(original).resize(16, 16, { fit: 'fill' }).greyscale().toBuffer();
      masked = await sharp(tiny).resize(width, height, { kernel: 'nearest' }).webp({ quality: 60 }).toBuffer();
      record.privacyStatus = 'PIXELATED_PREVIEW';
    }
    if (masked) {
      const hash = createHash('sha256').update(masked).digest('hex');
      const visualHash = await dhash(original);
      const duplicate = previous.find((item) => item.imageDhash && item.imageRefId && distance(item.imageDhash, visualHash) <= 4);
      record.imageSha256 = hash;
      record.imageDhash = visualHash;
      record.duplicateOf = duplicate?.id ?? null;
      record.imageRefId = duplicate?.imageRefId ?? null;
      const mappedCount = previous.filter((item) => item.facilityId !== null && item.facilityId === candidateIds[0] && item.imageStored).length;
      if (!duplicate && (candidateIds.length !== 1 || mappedCount < 30)) {
        imageToStore = masked;
        record.imageStored = true;
        record.imageRefId = id;
      }
    }
    } catch {
      record.privacyStatus = 'NO_SAFE_IMAGE';
      record.imageStored = false;
      record.imageRefId = null;
    }
  }
  if (imageToStore) await writeImage(id, imageToStore);
  await writeRecord(record);
  return { record, confirmationToken };
}

export async function confirmCollected(id: string, token: string, facilityId: number) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{48}$/.test(token) || !knownIds.has(facilityId)) return false;
  const record = await loadRecord(id);
  if (!record || record.reviewStatus !== 'PENDING' || record.confirmedByUser) return false;
  const supplied = Buffer.from(createHash('sha256').update(token).digest('hex'));
  const expected = Buffer.from(record.confirmationTokenHash);
  if (!timingSafeEqual(supplied, expected)) return false;
  await writeRecord({ ...record, facilityId, confirmedByUser: true }, true);
  return true;
}

export async function reviewCollected(id: string, facilityId: number | null, reviewStatus: CollectedRecognition['reviewStatus']) {
  if (!/^[a-f0-9-]{36}$/.test(id)) return null;
  const record = await loadRecord(id);
  if (!record || (facilityId !== null && !knownIds.has(facilityId))) return null;
  const updated = { ...record, facilityId, reviewStatus };
  await writeRecord(updated, true);
  return updated;
}

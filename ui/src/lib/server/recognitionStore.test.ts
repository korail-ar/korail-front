import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';

const directory = await mkdtemp(path.join(tmpdir(), 'korail-recognition-test-'));
process.env.RECOGNITION_STORAGE_DIR = directory;
const store = await import('./recognitionStore');

afterAll(async () => {
  if (directory.startsWith(tmpdir()) && path.basename(directory).startsWith('korail-recognition-test-')) {
    await rm(directory, { recursive: true, force: true });
  }
  delete process.env.RECOGNITION_STORAGE_DIR;
});

describe('private recognition collection', () => {
  it('masks OCR words, shares OCR and ORB images, and pixelates textless failures', async () => {
    const image = (await sharp({ create: { width: 100, height: 100, channels: 3, background: '#ffffff' } })
      .jpeg().toBuffer()).toString('base64');
    const input = { image, status: 'SUCCESS' as const, candidateIds: [26], text: 'MARUNOVA 010-1234-5678',
      confidence: 90, error: null, fields: [{ text: 'MARUNOVA', vertices: [
        { x: 20, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 35 }, { x: 20, y: 35 },
      ] }] };
    const first = await store.saveCollected(input);
    expect(first.record.imageStored).toBe(true);
    expect(first.record.recognizedText).not.toContain('010-1234-5678');
    const storedImage = await store.readCollectedImage(first.record.id);
    expect(storedImage).not.toBeNull();
    expect((await sharp(storedImage!).metadata()).format).toBe('webp');
    const corner = await sharp(storedImage!).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    expect(corner[0]).toBeLessThan(80);

    const duplicate = await store.saveCollected({ ...input, engine: 'ORB', text: '', fields: [],
      orbStatus: 'NEEDS_OCR', orbElapsedMs: 24, orbCandidateHash: null });
    expect(duplicate.record.imageStored).toBe(false);
    expect(duplicate.record.duplicateOf).toBe(first.record.id);
    expect(duplicate.record.imageRefId).toBe(first.record.id);
    expect(duplicate.record.engine).toBe('ORB');
    expect(await store.readCollectedImage(duplicate.record.id)).toEqual(storedImage);

    const failure = await store.saveCollected({ ...input, status: 'FAILURE', fields: [], text: '', error: 'OCR failed' });
    expect(failure.record.privacyStatus).toBe('PIXELATED_PREVIEW');
    expect(failure.record.imageRefId).toBe(first.record.id);

    const differentImage = (await sharp({ create: { width: 100, height: 100, channels: 3, background: '#d00000' } })
      .jpeg().toBuffer()).toString('base64');
    const separateFailure = await store.saveCollected({ ...input, image: differentImage, status: 'FAILURE',
      fields: [], text: '', error: 'no text' });
    expect(separateFailure.record.imageStored).toBe(true);
    expect(separateFailure.record.privacyStatus).toBe('PIXELATED_PREVIEW');
    expect(await store.readCollectedImage(separateFailure.record.id)).not.toBeNull();

    const unsafe = await store.saveCollected({ ...input, image: 'YQ==', fields: [], status: 'FAILURE' });
    expect(unsafe.record.privacyStatus).toBe('NO_SAFE_IMAGE');
    expect(unsafe.record.imageRefId).toBeNull();

    expect(await store.confirmCollected(first.record.id, first.confirmationToken, 26)).toBe(true);
    expect((await store.listCollected()).find((item) => item.id === first.record.id)?.facilityId).toBe(26);
    expect((await store.reviewCollected(first.record.id, 35, 'APPROVED'))?.facilityId).toBe(35);
    vi.resetModules();
    const restarted = await import('./recognitionStore');
    expect((await restarted.listCollected()).find((item) => item.id === first.record.id)?.facilityId).toBe(35);
    expect(await restarted.readCollectedImage(first.record.id)).toEqual(storedImage);
  });
});

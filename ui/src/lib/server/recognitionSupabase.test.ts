import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';

const objects = vi.hoisted(() => new Map<string, Buffer>());

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ storage: { from: () => ({
    list: async (folder: string, { limit, offset }: { limit: number; offset: number }) => ({
      data: [...objects.keys()].filter((name) => name.startsWith(`${folder}/`))
        .slice(offset, offset + limit).map((name) => ({ name: name.slice(folder.length + 1) })), error: null,
    }),
    download: async (pathname: string) => {
      const body = objects.get(pathname);
      return body ? { data: new Blob([new Uint8Array(body)]), error: null }
        : { data: null, error: { statusCode: '404' } };
    },
    upload: async (pathname: string, body: string | Buffer, { upsert }: { upsert?: boolean }) => {
      if (!upsert && objects.has(pathname)) return { error: new Error('duplicate pathname') };
      objects.set(pathname, Buffer.from(body));
      return { error: null };
    },
  }) } }),
}));

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'test-only-key';
const store = await import('./recognitionStore');

afterAll(() => { delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SECRET_KEY; objects.clear(); });

describe('private Supabase recognition storage', () => {
  it('persists an image and reviewable record across module reloads', async () => {
    const image = (await sharp({ create: { width: 40, height: 40, channels: 3, background: '#ffffff' } })
      .jpeg().toBuffer()).toString('base64');
    const saved = await store.saveCollected({ image, status: 'FAILURE', candidateIds: [], text: '',
      confidence: null, error: 'no match', fields: [] });
    expect(saved.record.imageStored).toBe(true);
    expect(saved.record.privacyStatus).toBe('FULL_FRAME');
    const storedImage = await store.readCollectedImage(saved.record.id);
    expect((await sharp(storedImage!).metadata()).format).toBe('webp');
    expect(await store.confirmCollected(saved.record.id, saved.confirmationToken, 26)).toBe(true);
    expect((await store.reviewCollected(saved.record.id, 26, 'APPROVED'))?.reviewStatus).toBe('APPROVED');
    vi.resetModules();
    const restarted = await import('./recognitionStore');
    expect((await restarted.listCollected())[0]).toMatchObject({ id: saved.record.id,
      facilityId: 26, reviewStatus: 'APPROVED' });
    expect(await restarted.readCollectedImage(saved.record.id)).not.toBeNull();
  });
});

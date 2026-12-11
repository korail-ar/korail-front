import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

const saveCollected = vi.hoisted(() => vi.fn(async () => ({
  record: { id: 'test-id', imageStored: true }, confirmationToken: 'test-token',
})));
vi.mock('@/lib/server/recognitionStore', () => ({ storageEnabled: () => true, saveCollected }));
vi.mock('@/lib/server/recognitionAuth', () => ({ sameOrigin: () => true }));

const { POST } = await import('./route');

describe('recognition collection API', () => {
  it('stores a failed OCR capture without a consent checkbox value', async () => {
    const request = new NextRequest('https://example.com/api/recognition-collection', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: 'YQ==', status: 'FAILURE', engine: 'OCR', fields: [] }),
    });
    const response = await POST(request);
    expect(response.status).toBe(201);
    expect(saveCollected).toHaveBeenCalledWith(expect.objectContaining({ status: 'FAILURE', engine: 'OCR' }));
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CollectedRecognition } from '@/lib/server/recognitionStore';

import RecognitionDashboard from './RecognitionDashboard';

const record: CollectedRecognition = { id: '00000000-0000-0000-0000-000000000001', createdAt: '2026-12-09T00:00:00.000Z',
  reviewStatus: 'PENDING', status: 'FAILURE', engine: 'OCR', facilityId: null, imageStored: true,
  imageRefId: '00000000-0000-0000-0000-000000000001', candidateIds: [], confidence: null,
  ocrUpstreamMs: null, recognizedText: 'test', error: null, imageSha256: null, imageDhash: null,
  duplicateOf: null, privacyStatus: 'PIXELATED_PREVIEW', source: 'CAMERA_OCR', orbStatus: null,
  orbElapsedMs: null, orbCandidateHash: null, consentGranted: false, confirmedByUser: false,
  confirmationTokenHash: '' };

afterEach(() => vi.unstubAllGlobals());

describe('recognition admin review', () => {
  it('hides excluded records and closes an enlarged image when its backdrop is clicked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ record: { ...record, reviewStatus: 'REJECTED' } })));
    render(<RecognitionDashboard configured authenticated
      inventory={{ facilities: [], unclassified: [], totalOcr: 0, totalOrb: 0,
        unmappedOcr: 0, duplicateGroups: 0 }} collected={[record, { ...record,
        id: '00000000-0000-0000-0000-000000000002', reviewStatus: 'REJECTED' }]}
      archiveAvailable={false} indexUpdated={null} storageStatus={null} />);

    expect(screen.getAllByRole('button', { name: '이미지 확대' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '이미지 확대' }));
    expect(screen.getByRole('dialog', { name: '수집 이미지 확대' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '확대 이미지 바깥쪽 닫기' }));
    expect(screen.queryByRole('dialog', { name: '수집 이미지 확대' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '제외' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '이미지 확대' })).toBeNull());
  });
});

import { describe, expect, it } from 'vitest';

import { buildHref } from '@/lib/station/useJourney';

import { selectedStartHref } from './useStartViewModel';

describe('lost route recovery', () => {
  it('replaces the start while keeping the destination and travel mode', () => {
    const journey = new URLSearchParams('start=west-gate&to=26&mode=accessible&step=3');
    const next = buildHref('/guide', journey, { step: 0 }, [
      'start', 'to', 'platform', 'mode',
    ]);
    const cameraHref = buildHref('/camera', journey, { next }, [
      'start', 'to', 'platform', 'mode',
    ]);
    const cameraParams = new URL(cameraHref, 'http://localhost').searchParams;

    const continued = new URL(
      selectedStartHref(cameraParams.get('next') ?? '', 'facility:1014'),
      'http://localhost',
    );
    expect(continued.pathname).toBe('/guide');
    expect(Object.fromEntries(continued.searchParams)).toEqual({
      to: '26', step: '0', mode: 'accessible', start: 'facility:1014',
    });
  });
});

import { describe, expect, it } from 'vitest';

import { pointInPolygon, polylineLength, segmentWalkability } from './spatial';

describe('spatial floor plan (revised original.svg)', () => {
  it('checks polygon boundaries and diagonal distance', () => {
    const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(pointInPolygon([0, 5], square)).toBe(true);
    expect(pointInPolygon([5, 5], square)).toBe(true);
    expect(pointInPolygon([11, 5], square)).toBe(false);
    expect(polylineLength([[0, 0], [3, 4]])).toBe(5);
  });

  it('allows the west cross corridor but rejects a line through the shops', () => {
    expect(segmentWalkability('3F', [852.3, 1155.34], [426.15, 1155.34], 3)).toBe('PASS');
    expect(segmentWalkability('3F', [852.3, 1110], [500, 1110])).toBe('FAIL');
  });

  it('lets an access edge enter only its own facility', () => {
    const intoMaruNova: [[number, number], [number, number]] = [[521.826, 1155.34], [521.826, 1126.619]];
    expect(segmentWalkability('3F', ...intoMaruNova)).toBe('FAIL');
    expect(segmentWalkability('3F', ...intoMaruNova, 0, '3F-S10')).toBe('PASS');
    expect(segmentWalkability('3F', ...intoMaruNova, 0, '3F-S11')).toBe('FAIL');
  });

  it('does not certify space outside the floor outline', () => {
    expect(segmentWalkability('3F', [20, 20], [40, 20])).toBe('UNVERIFIED');
  });
});

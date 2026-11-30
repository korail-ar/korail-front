import { describe, expect, it } from 'vitest';

import { countMeaningfulTurns, optimizeFloorGeometry } from './geometry';

describe('route geometry post-processing', () => {
  it('drops only collinear points on a skeleton corridor', () => {
    const route = optimizeFloorGeometry('3F', [[852.3, 416.68], [852.3, 500], [852.3, 681.84]]);
    expect(route.status).toBe('PASS');
    expect(route.points).toEqual([[852.3, 416.68], [852.3, 681.84]]);
  });

  it('keeps every corner instead of pulling a diagonal shortcut', () => {
    const points: [number, number][] = [[852.3, 947], [852.3, 1155.34], [426.15, 1155.34]];
    const route = optimizeFloorGeometry('3F', points);
    expect(route.points).toEqual(points);
    expect(route.finalLengthUnits).toBe(route.originalLengthUnits);
    expect(countMeaningfulTurns(route.points)).toBe(1);
  });

  it('does not claim space outside the floor outline is clear', () => {
    const points: [number, number][] = [[20, 20], [40, 20], [40, 40]];
    const route = optimizeFloorGeometry('3F', points);
    expect(route.status).toBe('UNVERIFIED');
    expect(route.points).toEqual(points);
  });
});

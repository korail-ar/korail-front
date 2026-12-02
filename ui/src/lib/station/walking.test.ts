import { describe, expect, it } from 'vitest';

import { detectStep, pathMeters, pathUntilMeters, pointAtMeters } from './walking';

describe('walking progress', () => {
  it('keeps the marker on the path and stops at the end', () => {
    const points = [[0, 0], [100, 0], [100, 100]] as const;
    const length = pathMeters(points, '3F');
    expect(length).toBeGreaterThan(0);
    expect(pointAtMeters(points, '3F', length / 4)[1]).toBe(0);
    expect(pointAtMeters(points, '3F', length * 2)).toEqual([100, 100]);
    expect(pathUntilMeters(points, '3F', length * 0.75)).toEqual([
      [0, 0], [100, 0], [100, 50],
    ]);
  });

  it('rejects a held peak and implausibly fast repeated peaks', () => {
    const state = { baseline: 9.8, high: false, lastStep: 0 };
    expect(detectStep(13, 1000, state)).toBe(true);
    expect(detectStep(13, 1100, state)).toBe(false);
    detectStep(9, 1150, state);
    expect(detectStep(13, 1200, state)).toBe(false);
    detectStep(9, 1400, state);
    expect(detectStep(13, 1500, state)).toBe(true);
  });
});

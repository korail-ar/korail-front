import { describe, expect, it } from 'vitest';

import {
  detectStep, gateDirection, oppositeGateHeading, oppositeRouteHeading, pathMeters,
  pathUntilMeters, pointAtMeters, routeBearing,
  updateReverseSteps,
} from './walking';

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

  it('only flags a clear reversed east/west heading', () => {
    const east = [1070, 417] as const;
    const west = [1012, 1748] as const;
    expect(gateDirection([[1000, 1000], [1000, 800]], east, west)).toBe('east');
    expect(gateDirection([[1000, 800], [1000, 1000]], east, west)).toBe('west');
    expect(gateDirection([[800, 1000], [1000, 1000]], east, west)).toBeNull();
    expect(oppositeGateHeading('east', 270)).toBe(true);
    expect(oppositeGateHeading('east', 100)).toBe(false);
    expect(oppositeGateHeading('west', 90)).toBe(true);
    const state = { reverseSteps: 0, forwardSteps: 0, blocked: false };
    expect(updateReverseSteps(state, true)).toBe(false);
    expect(updateReverseSteps(state, true)).toBe(false);
    expect(updateReverseSteps(state, true)).toBe(true);
    expect(updateReverseSteps(state, false)).toBe(true);
    expect(updateReverseSteps(state, false)).toBe(false);
  });

  it('uses measured plaza compass directions for route bearings', () => {
    const east = [1070, 417] as const;
    const west = [1012, 1748] as const;
    const towardEast = routeBearing([west, east], east, west);
    const towardWest = routeBearing([east, west], east, west);
    expect(towardEast).toBeCloseTo(84.5);
    expect(towardWest).toBeCloseTo(264.5);
    expect(oppositeRouteHeading(towardEast!, 267)).toBe(true);
    expect(oppositeRouteHeading(towardWest!, 82)).toBe(true);
    expect(oppositeRouteHeading(towardEast!, 82)).toBe(false);
  });
});

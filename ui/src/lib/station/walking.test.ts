import { describe, expect, it } from 'vitest';

import {
  detectStep, gateDirection, oppositeGateHeading, oppositeRelativeHeading,
  oppositeRouteHeading, pathMeters, pathUntilMeters, pointAtMeters, routeBearing,
  updateReverseSteps,
} from './walking';
import { DEFAULT_START, findPlace, findStartPoint } from './data';
import { findRouteNode, findRoute } from './route';
import { buildSteps } from './steps';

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
    expect(oppositeRelativeHeading(350, 170)).toBe(true);
    expect(oppositeRelativeHeading(350, 10)).toBe(false);
    const state = { reverseSteps: 0, forwardSteps: 0, blocked: false };
    expect(updateReverseSteps(state, true)).toBe(false);
    expect(updateReverseSteps(state, true)).toBe(false);
    expect(updateReverseSteps(state, true)).toBe(true);
    expect(updateReverseSteps(state, false)).toBe(true);
    expect(updateReverseSteps(state, false)).toBe(false);
  });

  it('classifies the actual east and west gate routes', () => {
    const east = findRouteNode(findStartPoint('east-gate').nodeId)!;
    const west = findRouteNode(findStartPoint('west-gate').nodeId)!;
    [3, 47].forEach((id) => {
      const destination = findPlace(id)!;
      const route = findRoute(DEFAULT_START.nodeId, destination.routeNodeId!, destination.floor)!;
      const directions = buildSteps(route, { startName: DEFAULT_START.name, destination })
        .filter((step) => step.kind === 'walk')
        .map((step) => gateDirection(step.points, east, west));
      expect(directions, destination.name).toContain(id === 3 ? 'east' : 'west');
    });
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

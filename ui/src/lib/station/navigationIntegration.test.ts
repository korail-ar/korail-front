import { describe, expect, it } from 'vitest';

import { START_POINTS, STATION } from './data';
import { routeFloorPolylines } from './floorCoordinates';
import { findNavigationRoute } from './navigation';
import { findRoute } from './route';
import { buildSteps } from './steps';

describe('navigation preview and instruction integration', () => {
  it('uses one final geometry for every QR start and mapped 3F facility', () => {
    START_POINTS.forEach((start) => STATION.places.forEach((place) => {
      if (!place.routeNodeId) return;
      const route = findRoute(start.nodeId, place.routeNodeId);
      expect(route, `${start.id} → ${place.id}`).not.toBeNull();
      const navigation = route!.navigation!;
      expect(navigation.validation.isValid).toBe(true);
      const walking = navigation.instructions.filter((step) => step.geometry.length > 1);
      const joined = walking.flatMap((step, index) => step.geometry.slice(index === 0 ? 0 : 1));
      if (route!.meters > 0) expect(joined).toEqual(route!.points);
      expect(buildSteps(route!, { startName: start.name, destination: place }).length)
        .toBe(navigation.metrics.instructionCount);
      const shortest = findNavigationRoute(`3F:${start.nodeId}`, `3F:${place.routeNodeId}`,
        { strategy: 'SHORTEST' })!;
      expect(route!.meters).toBeLessThanOrEqual(shortest.metrics.distanceMeters * 1.1 + 0.01);
    }));
  }, 120000);

  it('shares the same floor geometry between the 2D preview and the 3D adapter', () => {
    const route = findNavigationRoute(`3F:${START_POINTS[0].nodeId}`, '1F:1F_EDIT_N_mx2x4hvz_jr5d3')!;
    const lines = routeFloorPolylines(route);
    const floors = route.floorSegments.filter((segment) => segment.kind === 'floor');
    expect(lines.map((line) => line.floor)).toEqual(floors.map((segment) => segment.floor));
    lines.forEach((line, index) => {
      expect(line.points).toBe(floors[index].kind === 'floor' ? floors[index].points : null);
      expect(line.stationPoints).toHaveLength(line.points.length);
    });
  });
});

import { describe, expect, it } from 'vitest';

import { START_POINTS, STATION } from './data';
import { routeFloorPolylines } from './floorCoordinates';
import { findNavigationRoute } from './navigation';
import { findRoute } from './route';
import UNREACHABLE_PLACE_IDS from './knownGaps';
import { buildSteps } from './steps';

describe('navigation preview and instruction integration', () => {
  it('uses one final geometry for every QR start and every reachable facility on any floor', () => {
    START_POINTS.forEach((start) => STATION.places.forEach((place) => {
      if (!place.routeNodeId || UNREACHABLE_PLACE_IDS.has(place.id)) return;
      const route = findRoute(start.nodeId, place.routeNodeId, place.floor);
      expect(route, `${start.id} → ${place.id}`).not.toBeNull();
      const navigation = route!.navigation!;
      expect(navigation.validation.isValid).toBe(true);
      // Walking instructions, floor by floor, rebuild exactly the drawn path of that floor.
      const runs: { floor: string; points: (readonly [number, number])[] }[] = [];
      let startsNewRun = true;
      navigation.instructions.forEach((step) => {
        if (step.type.startsWith('ENTER_')) {
          startsNewRun = true;
          return;
        }
        if (step.geometry.length < 2) return;
        if (startsNewRun) {
          runs.push({ floor: step.floor, points: [] });
          startsNewRun = false;
        }
        const current = runs[runs.length - 1];
        current.points.push(...step.geometry.slice(current.points.length ? 1 : 0));
      });
      if (route!.meters > 0) {
        expect(runs.filter((run) => run.points.length).map((run) => run.points))
          .toEqual(route!.floorPaths.filter((path) => path.points.length > 1).map((path) => path.points));
      }
      // One card per floor change (the engine lists boarding and exiting separately).
      expect(buildSteps(route!, { startName: start.name, destination: place }).length)
        .toBe(navigation.metrics.instructionCount - navigation.metrics.floorTransferCount);
      const shortest = findNavigationRoute(`3F:${start.nodeId}`, `${place.floor}:${place.routeNodeId}`,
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

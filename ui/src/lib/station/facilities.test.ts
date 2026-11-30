import { describe, expect, it } from 'vitest';

import graphData from '@/data/navigation/graph.generated.json';

import { START_POINTS } from './data';
import { allFacilities, findFacility, routeToFacility } from './facilities';

const start = `3F:${START_POINTS[0].nodeId}`;

describe('facility access on the user skeleton', () => {
  it('keeps the display marker separate from the entrance node', () => {
    const facility = findFacility(26)!;
    expect(facility.displayPosition).toEqual([524.1, 1110.6]);
    expect(facility.entrances[0].connectedNodeId).toBe('3F_EDIT_N_mx1iprnz_30riu');
    expect(facility.entrances[0].position).toEqual([521.826, 1126.619]);
    const route = routeToFacility(start, 26)!;
    expect(route.validation.isValid).toBe(true);
    expect(route.validation.warnings).toContainEqual(
      expect.stringContaining('실제 출입구 위치 미확인'));
  });

  it('shares one entrance node for the south restrooms', () => {
    const [men, women] = [findFacility(46)!, findFacility(48)!];
    expect(men.entrances[0].connectedNodeId).toBe(women.entrances[0].connectedNodeId);
    expect(men.entrances[0].kind).toBe('SHARED_ENTRANCE');
  });

  it('reaches the east facilities from their own left-side entrances, not via exits', () => {
    [10, 14, 20].forEach((id) => {
      const route = routeToFacility(start, id)!;
      expect(route.validation.isValid, String(id)).toBe(true);
      expect(route.originalEdgeIds.some((edge) => /E04[67]$/.test(edge)), String(id)).toBe(false);
      expect(findFacility(id)!.entrances[0].position![0]).toBeGreaterThan(1110);
    });
  });

  it('reports unconfirmed facilities instead of guessing an entrance', () => {
    const unmapped = (graphData.unmappedFacilities as { placeId: number }[]).map((item) => item.placeId);
    unmapped.forEach((id) => expect(findFacility(id)!.entrances).toEqual([]));
    expect(allFacilities().filter((facility) => facility.floor === '3F')).toHaveLength(59);
    expect(routeToFacility(start, 26, { mode: 'ACCESSIBLE' })).toBeNull();
  });
});

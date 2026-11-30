import { describe, expect, it } from 'vitest';

import { START_POINTS } from './data';
import { findNavigationRoute, graphSummary } from './navigation';

const start = `3F:${START_POINTS[0].nodeId}`;
const MARU_NOVA = '3F:3F_EDIT_N_mx1iprnz_30riu';

describe('shared indoor navigation engine', () => {
  it('routes 3F concourse to MaruNova on axis-aligned skeleton lines only', () => {
    const route = findNavigationRoute(start, MARU_NOVA)!;
    expect(route.validation.isValid).toBe(true);
    expect(route.floorSegments).toHaveLength(1);
    const segment = route.floorSegments[0];
    if (segment.kind !== 'floor') throw new Error('missing floor route');
    expect(segment.points.slice(1).every((point, index) =>
      point[0] === segment.points[index][0] || point[1] === segment.points[index][1])).toBe(true);
    const shortest = findNavigationRoute(start, MARU_NOVA, { strategy: 'SHORTEST' })!;
    expect(route.metrics.distanceMeters)
      .toBeLessThanOrEqual(shortest.metrics.distanceMeters * 1.1 + 0.01);
  });

  it('keeps accessible travel on elevators and reports floors without one', () => {
    const route = findNavigationRoute(start, '4F:4F_EDIT_N_mx2wyzic_02epg', { mode: 'ACCESSIBLE' })!;
    const transfers = route.floorSegments.filter((segment) => segment.kind === 'transfer');
    expect(transfers.length).toBeGreaterThan(0);
    expect(transfers.every((segment) => segment.kind === 'transfer'
      && segment.connectorType === 'elevator')).toBe(true);
    // No elevator stops at 2F.
    expect(findNavigationRoute(start, '2F:2F_SK_N003', { mode: 'ACCESSIBLE' })).toBeNull();
  });

  it('supports same-origin and bidirectional inter-floor routes', () => {
    expect(findNavigationRoute(start, start)?.metrics.distanceMeters).toBe(0);
    expect(findNavigationRoute(start, '1F:1F_EDIT_N_mx2x4hvz_jr5d3')).not.toBeNull();
    expect(findNavigationRoute('1F:1F_EDIT_N_mx2x4hvz_jr5d3', start)).not.toBeNull();
    expect(graphSummary().nodes).toBeGreaterThan(0);
  });
});

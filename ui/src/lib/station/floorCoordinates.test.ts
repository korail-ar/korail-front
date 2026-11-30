import { describe, expect, it } from 'vitest';

import { START_POINTS } from './data';
import { toHtml3DPoint, toHtml3DRoute } from './floorCoordinates';
import { findNavigationRoute } from './navigation';

describe('HTML 3D route adapter', () => {
  it('aligns 2D SVG positions with the HTML map grid', () => {
    const markers = [
      { floor: '1F' as const, svg: [567, 1840] as const, html: [44.85, 99.6] },
      { floor: '2F' as const, svg: [297.6, 272.8] as const, html: [45.15, 89.05] },
      { floor: '3F' as const, svg: [1139.9, 955] as const, html: [64.17, 50.61] },
      { floor: '4F' as const, svg: [285.3, 809.1] as const, html: [32.8, 52.58] },
    ];
    markers.forEach(({ floor, svg, html }) => {
      const [x, z] = toHtml3DPoint(floor, [svg[0], svg[1]]);
      expect(Math.abs(x - html[0])).toBeLessThan(0.02);
      expect(Math.abs(z - html[1])).toBeLessThan(0.02);
    });
  });

  it('uses the exact 2D route points and both real transfer endpoints', () => {
    const route = findNavigationRoute(`3F:${START_POINTS[0].nodeId}`,
      '4F:4F_EDIT_N_mx2wzrff_eqcuw', { mode: 'ACCESSIBLE' })!;
    const view = toHtml3DRoute(route, '3층 맞이방', '틈새라면')!;
    const floors = route.floorSegments.filter((segment) => segment.kind === 'floor');
    expect(view.legs).toHaveLength(floors.length);
    view.legs.forEach((leg, index) => {
      const segment = floors[index];
      if (segment.kind !== 'floor') throw new Error('missing floor segment');
      expect(leg.pts).toEqual(segment.points.map((point) => toHtml3DPoint(leg.f, point)));
    });
    expect(view.path).toHaveLength(view.legs.reduce((sum, leg) => sum + leg.pts.length, 0));
    expect(view.trans).toHaveLength(route.floorSegments.filter((segment) =>
      segment.kind === 'transfer').length);
    view.trans.forEach((transfer, index) => {
      expect(transfer.fromPoint).toEqual(view.legs[index].pts.at(-1));
      expect(transfer.toPoint).toEqual(view.legs[index + 1].pts[0]);
      expect(transfer.link.n).toBe('승강기');
    });
  });
});

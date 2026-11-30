import { describe, expect, it } from 'vitest';

import { START_POINTS } from './data';
import { compareGraphAndGrid } from './gridAudit';
import { polylineWalkability } from './spatial';

describe('independent grid A* audit', () => {
  it('finds a collision-free comparison path for the required 3F routes', () => {
    ['3F:3F_EDIT_N_mx1iprnz_30riu', '3F:3F_EDIT_N_mx1isocw_xq5ip'].forEach((target) => {
      const result = compareGraphAndGrid(`3F:${START_POINTS[0].nodeId}`, target);
      expect(result.gridPoints.length, target).toBeGreaterThan(1);
      expect(polylineWalkability('3F', result.gridPoints)).toBe('PASS');
      expect(result.ratio, target).not.toBeNull();
      // Axis-aligned centerlines are longer than 8-direction grid paths; flag, never hide.
      expect(result.ratio!, target).toBeLessThan(1.6);
    });
  });
});

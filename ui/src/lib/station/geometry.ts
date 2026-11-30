import { polylineLength, polylineWalkability } from './spatial';
import type { MapPoint } from './types';

export interface OptimizedGeometry {
  points: MapPoint[];
  status: 'PASS' | 'FAIL' | 'UNVERIFIED';
  originalLengthUnits: number;
  finalLengthUnits: number;
}

const COLLINEAR_DEGREES = 0.5;
const SAME_POINT_EPSILON = 1e-6;

function deduplicate(points: readonly MapPoint[]): MapPoint[] {
  return points.filter((point, index) => index === 0
    || Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1])
      > SAME_POINT_EPSILON);
}

export function turnAngleDegrees(a: MapPoint, b: MapPoint, c: MapPoint): number {
  const first = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const second = Math.atan2(c[1] - b[1], c[0] - b[0]);
  return ((((second - first) * 180) / Math.PI + 540) % 360) - 180;
}

/**
 * Keep the skeleton centerline as routed: drop repeated and collinear points only.
 * No string pulling, so no diagonal shortcut is ever added after the search.
 */
export function optimizeFloorGeometry(
  floor: string, sourcePoints: readonly MapPoint[], allowedTarget: string | null = null,
): OptimizedGeometry {
  const original = deduplicate(sourcePoints);
  const points = original.filter((point, index) => index === 0 || index === original.length - 1
    || Math.abs(turnAngleDegrees(original[index - 1], point, original[index + 1]))
      > COLLINEAR_DEGREES);
  const lengthUnits = polylineLength(original);
  return {
    points, status: polylineWalkability(floor, points, 0, allowedTarget),
    originalLengthUnits: lengthUnits, finalLengthUnits: lengthUnits,
  };
}

export function countMeaningfulTurns(points: readonly MapPoint[], thresholdDegrees = 35): number {
  return points.slice(1, -1).reduce((count, point, index) => count
    + Number(Math.abs(turnAngleDegrees(points[index], point, points[index + 2]))
      >= thresholdDegrees), 0);
}

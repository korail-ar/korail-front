import { metersPerUnit } from './spatial';
import type { MapPoint } from './types';

export function pathMeters(points: readonly MapPoint[], floor: string): number {
  const scale = metersPerUnit(floor) ?? 0;
  return points.slice(1).reduce((sum, point, i) =>
    sum + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]) * scale, 0);
}

export function pointAtMeters(points: readonly MapPoint[], floor: string, meters: number): MapPoint {
  if (!points.length) return [0, 0];
  const scale = metersPerUnit(floor) ?? 0;
  let remaining = Math.max(0, meters);
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = Math.hypot(bx - ax, by - ay) * scale;
    if (remaining <= length && length > 0) {
      const fraction = remaining / length;
      return [ax + (bx - ax) * fraction, ay + (by - ay) * fraction];
    }
    remaining -= length;
  }
  return points[points.length - 1];
}

export function pathUntilMeters(points: readonly MapPoint[], floor: string, meters: number): MapPoint[] {
  if (!points.length) return [];
  const scale = metersPerUnit(floor) ?? 0;
  let remaining = Math.max(0, meters);
  const walked: MapPoint[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const length = Math.hypot(points[i][0] - points[i - 1][0],
      points[i][1] - points[i - 1][1]) * scale;
    if (remaining < length) {
      walked.push(pointAtMeters(points.slice(i - 1, i + 1), floor, remaining));
      return walked;
    }
    walked.push(points[i]);
    remaining -= length;
  }
  return walked;
}

/** Two alternating acceleration peaks with a human walking interval count as one step. */
export function detectStep(value: number, time: number, state: {
  baseline: number; high: boolean; lastStep: number;
}): boolean {
  // The detector keeps its tiny sensor history in this caller-owned object.
  /* eslint-disable no-param-reassign */
  state.baseline = state.baseline * 0.9 + value * 0.1;
  const delta = value - state.baseline;
  if (delta < 0.35) state.high = false;
  if (delta < 1.25 || state.high || time - state.lastStep < 330) return false;
  state.high = true;
  state.lastStep = time;
  /* eslint-enable no-param-reassign */
  return true;
}

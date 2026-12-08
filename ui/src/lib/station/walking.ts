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

/** Only classify legs with a clear component along the station's east/west gate axis. */
export function gateDirection(
  points: readonly MapPoint[], east: MapPoint, west: MapPoint,
): 'east' | 'west' | null {
  if (points.length < 2) return null;
  const [first, last] = [points[0], points[points.length - 1]];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const axisX = east[0] - west[0];
  const axisY = east[1] - west[1];
  const length = Math.hypot(dx, dy) * Math.hypot(axisX, axisY);
  if (!length) return null;
  const projection = (dx * axisX + dy * axisY) / length;
  if (Math.abs(projection) < 0.7) return null;
  return projection > 0 ? 'east' : 'west';
}

export function oppositeGateHeading(direction: 'east' | 'west', heading: number): boolean {
  if (!Number.isFinite(heading)) return false;
  const expected = direction === 'east' ? 90 : 270;
  const difference = Math.abs(((heading - expected + 540) % 360) - 180);
  return difference >= 120;
}

export function oppositeRelativeHeading(start: number, current: number): boolean {
  if (!Number.isFinite(start) || !Number.isFinite(current)) return false;
  const difference = Math.abs(((current - start + 540) % 360) - 180);
  return difference >= 120;
}

/** Convert the map's station axis to a rough compass bearing for any walking leg. */
export function routeBearing(points: readonly MapPoint[], east: MapPoint, west: MapPoint): number | null {
  if (points.length < 2) return null;
  const dx = points[points.length - 1][0] - points[0][0];
  const dy = points[points.length - 1][1] - points[0][1];
  const axisX = east[0] - west[0];
  const axisY = east[1] - west[1];
  if (!Math.hypot(dx, dy) || !Math.hypot(axisX, axisY)) return null;
  const eastward = dx * axisX + dy * axisY;
  const northward = -dx * axisY + dy * axisX;
  // Field compass readings at Daejeon Station: east plaza 82°, west plaza 267°.
  return (Math.atan2(eastward, northward) * 180 / Math.PI + 354.5) % 360;
}

export function oppositeRouteHeading(expected: number, heading: number): boolean {
  if (!Number.isFinite(expected) || !Number.isFinite(heading)) return false;
  const difference = Math.abs(((heading - expected + 540) % 360) - 180);
  return difference >= 110;
}

export function updateReverseSteps(state: {
  reverseSteps: number; forwardSteps: number; blocked: boolean;
}, opposite: boolean | null): boolean {
  /* eslint-disable no-param-reassign */
  if (opposite === null) {
    state.reverseSteps = 0;
    state.forwardSteps = 0;
    state.blocked = false;
  } else if (opposite) {
    state.reverseSteps += 1;
    state.forwardSteps = 0;
    if (state.reverseSteps >= 3) state.blocked = true;
  } else {
    state.reverseSteps = 0;
    state.forwardSteps += 1;
    if (state.forwardSteps >= 2) state.blocked = false;
  }
  /* eslint-enable no-param-reassign */
  return state.blocked;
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

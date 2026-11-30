import { FLOOR_PLANS, MAP_FLOORS, type MapFloor } from './data';
import type { NavigationRoute } from './navigation';
import type { MapPoint } from './types';

/**
 * Floor Coordinate Adapter: 층별 평면도 SVG 좌표 ↔ 역 공통 좌표(3층 격자 기준).
 * 2D 지도는 층별 좌표를 그대로, 3D 보기는 이 변환을 거친 같은 경로 형상을 그린다.
 */
export function isMapFloor(floor: string): floor is MapFloor {
  return (MAP_FLOORS as readonly string[]).includes(floor);
}

export function toStationPoint(floor: MapFloor, [x, y]: MapPoint): MapPoint {
  const [dx, dy] = FLOOR_PLANS[floor].offset;
  return [x + dx, y + dy];
}

export function fromStationPoint(floor: MapFloor, [x, y]: MapPoint): MapPoint {
  const [dx, dy] = FLOOR_PLANS[floor].offset;
  return [x - dx, y - dy];
}

/** HTML 3D 도면은 3층 격자(190 SVG 단위)를 10칸으로 축소하고 원점을 옮겼다. */
export function toHtml3DPoint(floor: MapFloor, point: MapPoint): MapPoint {
  const [x, y] = toStationPoint(floor, point);
  return [x / 19 + 4.175, y / 19 + 0.35];
}

export interface Html3DRoute {
  from: { f: MapFloor; m: { n: string; x: number; z: number; r: string } };
  to: { f: MapFloor; m: { n: string; x: number; z: number; r: string } };
  path: { f: MapFloor; x: number; z: number }[];
  trans: { fa: number; fb: number; link: { n: string; x: number; z: number };
    fromPoint: MapPoint; toPoint: MapPoint }[];
  floors: MapFloor[];
  legs: { f: MapFloor; pts: MapPoint[] }[];
  maxFi: number;
  goal: { f: MapFloor; x: number; z: number };
  active?: { f: MapFloor; pts: MapPoint[] };
}

const HTML_FLOORS: readonly MapFloor[] = ['1F', '2F', '3F', '4F'];
const CONNECTOR_NAMES = { stairs: '계단', escalator: '에스컬레이터',
  elevator: '승강기', ramp: '경사로' } as const;

/** 앱의 2D 경로 형상을 그대로 HTML 3D 도면에 전달한다. 별도의 경로 탐색은 하지 않는다. */
export function toHtml3DRoute(
  route: NavigationRoute, startName: string, destinationName: string,
  active?: { floor: MapFloor; points: readonly MapPoint[] },
): Html3DRoute | null {
  const segments = route.floorSegments;
  const legs = segments.flatMap((segment) => {
    if (segment.kind !== 'floor' || !isMapFloor(segment.floor) || !segment.points.length) return [];
    const { floor } = segment;
    return [{ f: floor, pts: segment.points.map((point) => toHtml3DPoint(floor, point)) }];
  });
  if (!legs.length) return null;
  const first = legs[0];
  const last = legs[legs.length - 1];
  const [sx, sz] = first.pts[0];
  const [dx, dz] = last.pts[last.pts.length - 1];
  const trans = segments.flatMap((segment, index) => {
    if (segment.kind !== 'transfer' || !isMapFloor(segment.fromFloor)
      || !isMapFloor(segment.toFloor)) return [];
    const before = segments.slice(0, index).reverse().find((item) => item.kind === 'floor');
    const after = segments.slice(index + 1).find((item) => item.kind === 'floor');
    if (before?.kind !== 'floor' || after?.kind !== 'floor'
      || !before.points.length || !after.points.length) return [];
    const fromPoint = toHtml3DPoint(segment.fromFloor, before.points[before.points.length - 1]);
    const toPoint = toHtml3DPoint(segment.toFloor, after.points[0]);
    return [{ fa: HTML_FLOORS.indexOf(segment.fromFloor), fb: HTML_FLOORS.indexOf(segment.toFloor),
      link: { n: CONNECTOR_NAMES[segment.connectorType], x: fromPoint[0], z: fromPoint[1] },
      fromPoint, toPoint }];
  });
  return {
    from: { f: first.f, m: { n: startName, x: sx, z: sz, r: 'facility' } },
    to: { f: last.f, m: { n: destinationName, x: dx, z: dz, r: 'facility' } },
    path: legs.flatMap(({ f, pts }) => pts.map(([x, z]) => ({ f, x, z }))),
    trans, floors: [...new Set(legs.map((leg) => leg.f))], legs,
    maxFi: Math.max(...legs.map((leg) => HTML_FLOORS.indexOf(leg.f))),
    goal: { f: last.f, x: dx, z: dz },
    active: active && active.points.length ? { f: active.floor,
      pts: active.points.map((point) => toHtml3DPoint(active.floor, point)) } : undefined,
  };
}

export interface FloorPolyline {
  floor: MapFloor;
  /** 층별 SVG 좌표(2D 지도와 같은 값) */
  points: MapPoint[];
  /** 역 공통 좌표(3D 보기) */
  stationPoints: MapPoint[];
}

/** 경로의 층별 구간을 순서대로 꺼낸다. 2D와 3D가 이 하나의 결과를 공유한다. */
export function routeFloorPolylines(route: NavigationRoute | null | undefined): FloorPolyline[] {
  return (route?.floorSegments ?? []).flatMap((segment) => {
    if (segment.kind !== 'floor' || !isMapFloor(segment.floor) || segment.points.length < 2) {
      return [];
    }
    const { floor, points } = segment;
    return [{ floor, points, stationPoints: points.map((point) => toStationPoint(floor, point)) }];
  });
}

export interface TransferPoint {
  floor: MapFloor;
  /** 층별 SVG 좌표 */
  point: MapPoint;
  stationPoint: MapPoint;
  connector: 'stairs' | 'escalator' | 'elevator' | 'ramp';
  role: 'board' | 'alight';
  toFloor: MapFloor;
}

/**
 * 층간 이동의 실제 탑승·하차 지점(앞 층 구간의 끝, 다음 층 구간의 시작).
 * 서로 다른 층의 점을 잇는 선은 만들지 않는다.
 */
export function routeTransferPoints(route: NavigationRoute | null | undefined): TransferPoint[] {
  const segments = route?.floorSegments ?? [];
  return segments.flatMap((segment, index) => {
    if (segment.kind !== 'transfer') return [];
    const before = segments.slice(0, index).reverse().find((item) => item.kind === 'floor');
    const after = segments.slice(index + 1).find((item) => item.kind === 'floor');
    const points: TransferPoint[] = [];
    if (before?.kind === 'floor' && isMapFloor(before.floor) && isMapFloor(segment.toFloor)) {
      const point = before.points[before.points.length - 1];
      points.push({ floor: before.floor, point, stationPoint: toStationPoint(before.floor, point),
        connector: segment.connectorType, role: 'board', toFloor: segment.toFloor });
    }
    if (after?.kind === 'floor' && isMapFloor(after.floor)) {
      const point = after.points[0];
      points.push({ floor: after.floor, point, stationPoint: toStationPoint(after.floor, point),
        connector: segment.connectorType, role: 'alight', toFloor: after.floor });
    }
    return points;
  });
}

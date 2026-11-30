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

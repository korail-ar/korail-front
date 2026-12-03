import { ROUTE_FLOOR, type MapFloor } from './data';
import { findRouteNode } from './route';
import type { MapPoint } from './types';
import type { Journey } from './useJourney';

/** 경로 화면들(W06~W09)이 공통으로 지도에 올리는 출발 위치·목적지·층별 경로선. */
export default function getJourneyMapLayers({ start, destination, route }: Journey) {
  const startPoint: MapPoint | null = findRouteNode(start.nodeId, start.floor);
  const destinationPoint = route?.points[route.points.length - 1] ?? null;
  const routeByFloor: Partial<Record<MapFloor, MapPoint[][]>> = {};
  route?.floorPaths.forEach(({ floor, points }) => {
    routeByFloor[floor] = [...(routeByFloor[floor] ?? []), points];
  });

  return {
    routeByFloor,
    start: startPoint ? { point: startPoint, label: start.name, floor: start.floor ?? ROUTE_FLOOR } : undefined,
    destination:
      destination && destinationPoint && route
        ? { point: destinationPoint, label: destination.name, floor: route.floor }
        : undefined,
  };
}

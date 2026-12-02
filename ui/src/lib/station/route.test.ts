import { describe, expect, it } from 'vitest';

import { PLATFORMS, START_POINTS, STATION, findPlace } from './data';
import { findRoute, findShortestPath, roundMeters, toMinutes } from './route';
import UNREACHABLE_PLACE_IDS from './knownGaps';
import { buildSteps } from './steps';

describe('findShortestPath', () => {
  const adjacency = new Map([
    [
      'A',
      [
        { to: 'B', length: 1 },
        { to: 'C', length: 5 },
      ],
    ],
    [
      'B',
      [
        { to: 'A', length: 1 },
        { to: 'C', length: 1 },
      ],
    ],
    [
      'C',
      [
        { to: 'A', length: 5 },
        { to: 'B', length: 1 },
      ],
    ],
    ['D', []],
  ]);

  it('가장 짧은 길을 고른다', () => {
    expect(findShortestPath('A', 'C', adjacency)).toEqual({ nodeIds: ['A', 'B', 'C'], length: 2 });
  });

  it('출발과 도착이 같으면 길이 0', () => {
    expect(findShortestPath('A', 'A', adjacency)).toEqual({ nodeIds: ['A'], length: 0 });
  });

  it('이어지지 않았거나 없는 노드면 null', () => {
    expect(findShortestPath('A', 'D', adjacency)).toBeNull();
    expect(findShortestPath('A', 'Z', adjacency)).toBeNull();
  });
});

describe('거리·시간 표기', () => {
  it('시간은 최소 1분', () => {
    expect(toMinutes(10)).toBe(1);
    expect(toMinutes(150)).toBe(2);
  });

  it('거리는 5m·10m 단위로 반올림한다', () => {
    expect(roundMeters(2)).toBe(5);
    expect(roundMeters(43)).toBe(45);
    expect(roundMeters(124)).toBe(120);
  });
});

describe('3층 그래프 데이터', () => {
  it('맞이방에서 마루노바까지 사용자 Skeleton 통로만 따라가고 안내 단계가 경로와 일치한다', () => {
    const destination = findPlace(26)!;
    const route = findRoute(START_POINTS[0].nodeId, destination.routeNodeId!)!;
    expect(route.nodeIds[0]).toBe(START_POINTS[0].nodeId);
    expect(route.nodeIds.at(-1)).toBe(destination.routeNodeId);
    expect(route.points.slice(1).every((point, index) =>
      point[0] === route.points[index][0] || point[1] === route.points[index][1])).toBe(true);
    expect(route.meters).toBeGreaterThan(0);
    expect(buildSteps(route, { startName: START_POINTS[0].name, destination }))
      .toHaveLength(route.navigation!.metrics.instructionCount);
  });
  it('4층 남측을 포함한 모든 시설로 경로가 연결된다', () => {
    const cut = STATION.places.filter((place) => place.routeNodeId
      && !findRoute(START_POINTS[0].nodeId, place.routeNodeId, place.floor)).map((place) => place.id);
    expect(new Set(cut)).toEqual(UNREACHABLE_PLACE_IDS);
  });

  it('4층 남측 세 시설에 일반·교통약자 경로가 모두 이어진다', () => {
    [4009, 4010, 4011].forEach((id) => {
      const place = findPlace(id)!;
      expect(findRoute(START_POINTS[0].nodeId, place.routeNodeId!, place.floor), place.name)
        .not.toBeNull();
      const accessible = findRoute(START_POINTS[0].nodeId, place.routeNodeId!, place.floor,
        'ACCESSIBLE');
      expect(accessible, `${place.name} 교통약자 경로`).not.toBeNull();
      expect(accessible?.navigation?.floorSegments.filter((segment) => segment.kind === 'transfer')
        .every((segment) => segment.kind === 'transfer' && segment.connectorType === 'elevator'))
        .toBe(true);
    });
  });

  it('평면도 안쪽의 출구 접근점과 동측 1·3층 계단까지 연결한다', () => {
    [47, 1011, 1012, 1025, 2011].forEach((id) => {
      const place = findPlace(id)!;
      expect(place.routeNodeId, place.name).not.toBeNull();
      expect(place.isApproximate).toBe(true);
      const route = findRoute(START_POINTS[0].nodeId, place.routeNodeId!, place.floor);
      expect(route, place.name).not.toBeNull();
      expect(route?.floorPaths.at(-1)?.floor).toBe(place.floor);
      expect(route?.nodeIds.at(-1)).toBe(place.routeNodeId);
    });
    const east = findPlace(1012)!;
    const eastRoute = findRoute(START_POINTS[0].nodeId, east.routeNodeId!, east.floor)!;
    expect(eastRoute.nodeIds).toContain('1F_EAST_STAIR');
    expect(eastRoute.nodeIds.at(-1)).toBe('1F_EXIT_E1');
  });

  it('모든 QR 출발 위치에서 위치를 아는 모든 시설까지 길이 있다', () => {
    const routable = STATION.places.filter((place) => place.routeNodeId
      && !UNREACHABLE_PLACE_IDS.has(place.id));
    START_POINTS.forEach((start) => {
      routable.forEach((place) => {
        expect(findRoute(start.nodeId, place.routeNodeId as string, place.floor), place.name).not.toBeNull();
      });
    });
  });

  it('운행 중인 타는 곳은 모두 승강장 연결통로로 이어진다', () => {
    PLATFORMS.filter((platform) => platform.isInService).forEach((platform) => {
      expect(findPlace(platform.placeId)?.category).toBe('platform_access');
    });
  });

  it('지도에 있는 시설은 좌표가 지도 범위 안에 있다', () => {
    const [x, y, width, height] = STATION.viewBox;
    STATION.places
      .filter((place) => place.onMap)
      .forEach((place) => {
        expect(place.x).toBeGreaterThanOrEqual(x);
        expect(place.x).toBeLessThanOrEqual(x + width);
        expect(place.y).toBeGreaterThanOrEqual(y);
        expect(place.y).toBeLessThanOrEqual(y + height);
      });
  });
});

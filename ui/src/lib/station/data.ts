import graphData from '@/data/navigation/graph.generated.json';
import rawStationData from '@/data/station/station3f.generated.json';

import type {
  CategoryInfo,
  MapPoint,
  PlaceCategory,
  StartPoint,
  StationData,
  StationPlace,
} from './types';

// scripts/import-skeleton-candidate.py가 만든 3층 그래프(개정 평면도 좌표). JSON import는 넓은 타입으로 추론되므로 좁혀 쓴다.
export const STATION = rawStationData as unknown as StationData;

export const MAP_FLOORS = ['4F', '3F', '2F', '1F'] as const;
export type MapFloor = (typeof MAP_FLOORS)[number];
export interface FloorPlan {
  /** 개정 평면도(2026-11-29). 경로·시설 좌표는 이 SVG의 viewBox 좌표다. */
  src: string;
  width: number;
  height: number;
  /** 층별 좌표에 더하면 3층 좌표와 격자(1칸 = 190)가 겹친다. 3D 보기에서 층을 쌓을 때 쓴다. */
  offset: MapPoint;
}

export const FLOOR_PLANS: Record<MapFloor, FloorPlan> = {
  '4F': { src: '/station-skeleton/4F/original.svg', width: 700, height: 1033, offset: [258.5, 183.4] },
  '3F': { src: '/station-skeleton/3F/original.svg', width: 1894, height: 1977, offset: [0, 0] },
  '2F': { src: '/station-skeleton/2F/original.svg', width: 700, height: 589, offset: [480.9, 1412.5] },
  '1F': { src: '/station-skeleton/1F/original.svg', width: 1270, height: 2039, offset: [205.7, 45.8] },
};

/** 12월 8일 전달된 최종 평면도. 홈의 층별 2D 보기에 사용한다. */
export const LATEST_FLOOR_PLANS: Record<MapFloor, { src: string; viewBox: readonly [number, number, number, number] }> = {
  '4F': { src: '/maps/latest/4F.svg', viewBox: [453, 359, 492, 743] },
  '3F': { src: '/maps/latest/3F.svg', viewBox: [41, 125, 1885, 1851] },
  '2F': { src: '/maps/latest/2F.svg', viewBox: [610, 1484, 657, 470] },
  '1F': { src: '/maps/latest/1F.svg', viewBox: [454, 101, 1132, 1893] },
};

/** 지도에 보여 줄 범위(층별 평면도 좌표). 평면도의 머리말·범례는 뺐다. */
export const MAP_VIEWBOXES: Record<MapFloor, readonly [number, number, number, number]> = {
  '4F': [126, 180, 365, 722],
  '3F': [0, 128, 1837, 1832],
  '2F': [61, 76, 637, 436],
  '1F': [179, 73, 1024, 1845],
};

export const FLOOR_LABELS: Record<MapFloor, string> = {
  '4F': '4층',
  '3F': '3층',
  '2F': '2층',
  '1F': '1층',
};

/** 경로 데이터가 있는 층. 다른 층은 지도만 보여준다. */
export const ROUTE_FLOOR: MapFloor = '3F';
export const ROUTE_FLOOR_LABEL = '3층';
/** 경로 지도 아래 설명. 경로·위치는 도면에서 추정한 값이라 늘 밝혀 둔다. */
export const ROUTE_MAP_CAPTION = '개정 평면도 / 경로는 현장 확인 전 추정';
/** 화면 간 이동에서 경로 정보를 유지할 주소 항목 */
export const JOURNEY_KEYS = ['start', 'to', 'platform', 'mode'] as const;

export const CATEGORY_INFO: Record<PlaceCategory, CategoryInfo> = {
  shop: { label: '매장', icon: 'shop', description: '역 안 매장' },
  elevator: { label: '엘리베이터', icon: 'elevator', description: '층을 오가는 승강기' },
  restroom: { label: '화장실', icon: 'toilet', description: '역 안 화장실' },
  facility: { label: '편의시설', icon: 'info', description: '이용객 편의시설' },
  platform_access: {
    label: '승강장 연결통로',
    icon: 'train',
    description: '타는 곳으로 내려가는 연결통로',
  },
  vertical_transport: {
    label: '계단·에스컬레이터',
    icon: 'stairs',
    description: '층을 오가는 계단·에스컬레이터',
  },
  entrance: { label: '출입구', icon: 'car', description: '역 출입구' },
  ticketing: { label: '승차권', icon: 'ticket', description: '승차권 구매·변경·환불 문의' },
  parking: { label: '주차장', icon: 'car', description: '역 주차장' },
};

export type QuickFilterId = 'transit' | 'exit' | 'restroom';

interface QuickFilter extends CategoryInfo {
  id: QuickFilterId;
  matches: (place: StationPlace) => boolean;
}

const TRANSIT_ALIASES = ['지하철', '도시철도'];

/**
 * 홈·검색 화면의 바로가기(Figma: 정류장 · 출구 · 화장실). 아이콘은 Figma 그대로 train · car · toilet.
 * 정류장은 연계교통 기능이 정해지면 유지하고, 빠지면 삭제할 예정(디자인팀 전달 사항).
 */
export const QUICK_FILTERS: readonly QuickFilter[] = [
  {
    id: 'transit',
    label: '정류장',
    icon: 'train',
    matches: (place) => place.aliases.some((alias) => TRANSIT_ALIASES.includes(alias)),
  },
  { id: 'exit', label: '출구', icon: 'car', matches: (place) => place.category === 'entrance' },
  {
    id: 'restroom',
    label: '화장실',
    icon: 'toilet',
    matches: (place) => place.category === 'restroom',
  },
];

export function isQuickFilterId(value: string | null): value is QuickFilterId {
  return QUICK_FILTERS.some((filter) => filter.id === value);
}

/** QR 시작 위치에서 가장 가까운 사용자 Skeleton 노드(scripts/import-skeleton-candidate.py가 고른다). */
function startNode(id: string): string {
  const node = (graphData.startPoints as Record<string, { node: string }>)[id]?.node;
  if (!node) throw new Error(`QR 시작 위치 ${id}의 그래프 노드가 없습니다.`);
  return node;
}

/**
 * QR 안내 시작 위치. QR 코드는 `/?start=<id>` 주소를 담는다.
 * 실제 QR 설치 자리가 정해지면 이 목록만 바꾸면 된다(지금은 예시 자리).
 */
export const START_POINTS: readonly StartPoint[] = [
  { id: 'concourse', name: '3층 맞이방', nodeId: startNode('concourse') },
  { id: 'east-gate', name: '동광장 출입구 안쪽', nodeId: startNode('east-gate') },
  { id: 'west-gate', name: '서광장 출입구 안쪽', nodeId: startNode('west-gate') },
  { id: 'ticket-office', name: '매표소 앞', nodeId: startNode('ticket-office') },
];

export const DEFAULT_START = START_POINTS[0];

export function findStartPoint(id: string | null): StartPoint {
  if (id?.startsWith('facility:')) {
    const place = STATION.places.find((item) => item.id === Number(id.slice('facility:'.length)));
    if (place?.routeNodeId) {
      return { id, name: `${place.name} 근처`, nodeId: place.routeNodeId, floor: place.floor };
    }
  }
  return START_POINTS.find((point) => point.id === id) ?? DEFAULT_START;
}

const PLACES_BY_ID = new Map(STATION.places.map((place) => [place.id, place]));
const NODES_BY_ID = new Map(STATION.nodes.map((node) => [node.id, node]));

export function findPlace(id: string | number | null): StationPlace | undefined {
  if (id === null || id === '') {
    return undefined;
  }
  return PLACES_BY_ID.get(Number(id));
}

export function findNode(id: string) {
  return NODES_BY_ID.get(id);
}

/**
 * 타는 곳 번호 → 승강장 연결통로(place id). 지도(web-3F-map) 기준으로 두 번호가 한 통로를 쓴다.
 * 1·2번은 디자인팀 지도에 '미운행'으로 표시되어 있어 고를 수 없게 둔다.
 */
export const PLATFORMS: readonly { number: number; placeId: number; isInService: boolean }[] = [
  { number: 1, placeId: 53, isInService: false },
  { number: 2, placeId: 53, isInService: false },
  { number: 3, placeId: 44, isInService: true },
  { number: 4, placeId: 44, isInService: true },
  { number: 5, placeId: 34, isInService: true },
  { number: 6, placeId: 34, isInService: true },
  { number: 7, placeId: 29, isInService: true },
  { number: 8, placeId: 29, isInService: true },
  { number: 9, placeId: 18, isInService: true },
  { number: 10, placeId: 18, isInService: true },
  { number: 11, placeId: 8, isInService: true },
  { number: 12, placeId: 8, isInService: true },
];

export function findPlatform(value: string | null) {
  return PLATFORMS.find((platform) => String(platform.number) === value && platform.isInService);
}

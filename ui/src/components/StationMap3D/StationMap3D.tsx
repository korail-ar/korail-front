'use client';

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

import RecenterControl from '@/components/MapControl/RecenterControl';
import MapLabel from '@/components/MapLabel/MapLabel';
import RouteEndpoint from '@/components/RouteEndpoint/RouteEndpoint';
import RouteLine from '@/components/RouteLine/RouteLine';
import cn from '@/lib/cn';
import {
  FLOOR_LABELS,
  FLOOR_PLANS,
  MAP_FLOORS,
  MAP_VIEWBOXES,
  ROUTE_FLOOR,
  type MapFloor,
} from '@/lib/station/data';
import {
  routeFloorPolylines, routeTransferPoints, toStationPoint, type TransferPoint,
} from '@/lib/station/floorCoordinates';
import type { NavigationRoute } from '@/lib/station/navigation';
import type { MapPoint } from '@/lib/station/types';

interface StationMap3DProps {
  className?: string;
  /** QR 안내 시작 위치(3층) */
  start?: { point: MapPoint; label: string };
  /** 왼쪽 아래 도구 자리(예: 2D 보기 버튼) */
  toolbarStart?: ReactNode;
  /** 2D 지도와 같은 경로. 층별 구간을 Floor Coordinate Adapter로 옮겨 각 바닥판에 그린다. */
  route?: NavigationRoute | null;
  /** 목적지(층별 좌표) */
  destination?: { point: MapPoint; label: string; floor: MapFloor };
  /** 고를 층. 바뀌면 그 층으로 맞춘다(예: 안내 단계의 층). */
  focusFloor?: MapFloor;
  /** 지금 안내 중인 구간. 같은 층의 나머지 경로보다 진하게 그린다. */
  highlight?: { floor: MapFloor; points: readonly MapPoint[] };
  /** 'all': 모든 층의 경로, 'selected': 고른 층의 경로만 */
  routeScope?: 'all' | 'selected';
}

// 층간 이동 기호(계단·에스컬레이터·엘리베이터를 글자와 색으로 구분)
const CONNECTOR_GLYPHS: Record<TransferPoint['connector'], { text: string; color: string; name: string }> = {
  stairs: { text: '계', color: '#7c3aed', name: '계단' },
  escalator: { text: '에', color: '#0891b2', name: '에스컬레이터' },
  elevator: { text: '승', color: '#16a34a', name: '엘리베이터' },
  ramp: { text: '경', color: '#ca8a04', name: '경사로' },
};

// 처음 보기 각도(Figma 250:621 프로토타입 값).
const DEFAULT_ROTATION = -31;
const DEFAULT_TILT = 57;
const TILT_RANGE = { min: 36, max: 72 };
const ROTATE_PER_PX = 0.45;
const TILT_PER_PX = 0.22;
const KEYBOARD_ROTATE_DEG = 10;
// 층 사이 높이(px)와 바닥판 최대 폭. 지도 상자가 좁으면 폭의 72%까지만 쓴다.
const FLOOR_GAP_PX = 34;
const MAX_SLAB_WIDTH = 230;
const SLAB_WIDTH_RATIO = 0.56;
// 이만큼 움직이기 전까지는 누름(층 선택)으로 본다.
const DRAG_THRESHOLD_PX = 5;

/** 층별 보기 범위를 3층 좌표(격자 정렬)로 옮긴 상자 */
function stackedBox(floor: MapFloor) {
  const [x, y, w, h] = MAP_VIEWBOXES[floor];
  const [dx, dy] = FLOOR_PLANS[floor].offset;
  return [x + dx, y + dy, w, h] as const;
}

// 네 층 지도를 모두 덮는 영역. 층별 오프셋을 더하면 격자가 겹쳐 층이 정렬된다.
const UNION = (() => {
  const boxes = MAP_FLOORS.map(stackedBox);
  const minX = Math.min(...boxes.map(([x]) => x));
  const minY = Math.min(...boxes.map(([, y]) => y));
  const maxX = Math.max(...boxes.map(([x, , w]) => x + w));
  const maxY = Math.max(...boxes.map(([, y, , h]) => y + h));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
})();

const toPercent = (value: number, origin: number, size: number) =>
  `${((value - origin) / size) * 100}%`;

/** 아래층부터 쌓는 순서 */
const FLOORS_BOTTOM_UP = [...MAP_FLOORS].reverse();

/**
 * 층별 2D 지도를 쌓아 올린 3D 보기(Figma W01 · 250:621). 끌어서 돌리고 기울이며, 층을 눌러 고른다.
 * 실내 위치 추적이 아니라 QR 안내 시작 위치만 표시한다.
 */
export default function StationMap3D({
  className, start, toolbarStart, route, destination, focusFloor, highlight, routeScope = 'all',
}: StationMap3DProps) {
  const routeLines = routeFloorPolylines(route);
  const transferPoints = routeTransferPoints(route);
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [rotation, setRotation] = useState(DEFAULT_ROTATION);
  const [tilt, setTilt] = useState(DEFAULT_TILT);
  const [selectedFloor, setSelectedFloor] = useState<MapFloor>(focusFloor ?? ROUTE_FLOOR);
  // 안내 단계가 다른 층으로 넘어가면 고른 층도 따라간다.
  const [syncedFloor, setSyncedFloor] = useState(focusFloor);
  if (focusFloor !== syncedFloor) {
    setSyncedFloor(focusFloor);
    if (focusFloor) setSelectedFloor(focusFloor);
  }
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // 3층 바닥판 위 출발 지점(크기 0)과, 그 화면 위치에 띄우는 출발 표시.
  const startAnchorRef = useRef<HTMLSpanElement>(null);
  const startMarkerRef = useRef<HTMLSpanElement>(null);
  const destinationAnchorRef = useRef<HTMLSpanElement>(null);
  const destinationMarkerRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return undefined;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 출발 표시는 3D 장면 밖의 평면 요소로 그린다. 장면 안에 두면 바닥판과 함께 기울어 옆에서 본 선처럼
  // 보이고 위층 바닥판에 가려지기 때문이다. 바닥판 위 기준점의 화면 위치를 읽어 DOM에 바로 적는다.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const containerRect = container.getBoundingClientRect();
    [[startAnchorRef, startMarkerRef], [destinationAnchorRef, destinationMarkerRef]]
      .forEach(([anchorRef, markerRef]) => {
        const anchor = anchorRef.current;
        const marker = markerRef.current;
        if (!anchor || !marker) return;
        const anchorRect = anchor.getBoundingClientRect();
        marker.style.left = `${anchorRect.left - containerRect.left}px`;
        marker.style.top = `${anchorRect.top - containerRect.top}px`;
        marker.style.visibility = 'visible';
      });
  }, [rotation, tilt, width, selectedFloor, start, destination]);

  const selectedIndex = FLOORS_BOTTOM_UP.indexOf(selectedFloor);
  const slabWidth = Math.min(MAX_SLAB_WIDTH, width * SLAB_WIDTH_RATIO);
  const slabHeight = (slabWidth * UNION.height) / UNION.width;

  const rotateBy = (dx: number, dy: number) => {
    setRotation((value) => value + dx * ROTATE_PER_PX);
    setTilt((value) =>
      Math.min(TILT_RANGE.max, Math.max(TILT_RANGE.min, value - dy * TILT_PER_PX)),
    );
  };

  const reset = () => {
    setRotation(DEFAULT_ROTATION);
    setTilt(DEFAULT_TILT);
    setSelectedFloor(ROUTE_FLOOR);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = drag;
    if (!current) {
      return;
    }
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
      return;
    }
    if (!current.moved) {
      // 끌기가 시작된 뒤에만 포인터를 잡는다(먼저 잡으면 층 버튼 누름이 사라진다).
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    rotateBy(dx, dy);
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
  };

  const handlePointerUp = () => {
    // 끈 뒤에 바로 이어지는 click이 층 선택으로 처리되지 않게 한 틱 뒤에 지운다.
    setTimeout(() => {
      drag.current = null;
    }, 0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEYBOARD_ROTATE_DEG / ROTATE_PER_PX, 0],
      ArrowRight: [KEYBOARD_ROTATE_DEG / ROTATE_PER_PX, 0],
      ArrowUp: [0, KEYBOARD_ROTATE_DEG / TILT_PER_PX],
      ArrowDown: [0, -KEYBOARD_ROTATE_DEG / TILT_PER_PX],
    };
    if (event.key in moves) {
      event.preventDefault();
      rotateBy(...moves[event.key]);
    }
  };

  const selectFloor = (floor: MapFloor) => {
    if (drag.current?.moved) {
      return;
    }
    setSelectedFloor(floor);
  };

  const sceneStyle: CSSProperties = {
    width: slabWidth,
    height: slabHeight,
    transform: `translate(-50%, -50%) rotateX(${tilt}deg) rotateZ(${rotation}deg)`,
  };

  return (
    <div className={cn('relative overflow-hidden bg-surface', className)}>
      {/* 끌어서 돌리기·방향키를 직접 처리하는 위젯이라 포커스와 입력을 받는다. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={containerRef}
        role="application"
        aria-label="대전역 층별 3D 지도. 끌거나 방향키로 돌려 볼 수 있어요"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className="absolute inset-0 cursor-grab touch-none select-none [perspective:900px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus active:cursor-grabbing"
      >
        {slabWidth > 0 && (
          <div
            className="absolute top-[54%] left-1/2 [transform-style:preserve-3d]"
            style={sceneStyle}
          >
            {FLOORS_BOTTOM_UP.map((floor, index) => {
              const [x, y, w, h] = stackedBox(floor);
              const [viewX, viewY] = MAP_VIEWBOXES[floor];
              const plan = FLOOR_PLANS[floor];
              const isSelected = floor === selectedFloor;
              return (
                <button
                  key={floor}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${FLOOR_LABELS[floor]} 보기`}
                  onClick={() => selectFloor(floor)}
                  className={cn(
                    'absolute inset-0 rounded-xs border-[1.5px] transition-opacity [transform-style:preserve-3d] focus-visible:outline-2 focus-visible:outline-focus',
                    // 고른 층 위에 있는 층은 거의 투명하게 해 고른 층이 가려지지 않게 한다.
                    isSelected && 'border-brand bg-map-zone opacity-100',
                    !isSelected && index > selectedIndex && 'border-map-zone-line opacity-15',
                    !isSelected &&
                      index < selectedIndex &&
                      'border-map-zone-line bg-map-zone/70 opacity-45',
                  )}
                  style={{ transform: `translateZ(${index * FLOOR_GAP_PX}px)` }}
                >
                  {/* 평면도의 머리말·범례는 보기 범위 밖이라 잘라 낸다. */}
                  <span
                    className="absolute overflow-hidden"
                    style={{
                      left: toPercent(x, UNION.x, UNION.width),
                      top: toPercent(y, UNION.y, UNION.height),
                      width: `${(w / UNION.width) * 100}%`,
                      height: `${(h / UNION.height) * 100}%`,
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 3D 변환 안에 쓰는 정적 SVG라 최적화가 필요 없다. */}
                    <img
                      src={plan.src}
                      alt=""
                      draggable={false}
                      className="absolute max-w-none"
                      style={{
                        left: `${(-viewX / w) * 100}%`,
                        top: `${(-viewY / h) * 100}%`,
                        width: `${(plan.width / w) * 100}%`,
                        height: `${(plan.height / h) * 100}%`,
                      }}
                    />
                  </span>
                  {(routeScope === 'all' || floor === selectedFloor)
                    && routeLines.some((line) => line.floor === floor) && (
                    <svg
                      aria-hidden
                      className="pointer-events-none absolute overflow-visible"
                      viewBox={`${x} ${y} ${w} ${h}`}
                      style={{
                        left: toPercent(x, UNION.x, UNION.width),
                        top: toPercent(y, UNION.y, UNION.height),
                        width: `${(w / UNION.width) * 100}%`,
                        height: `${(h / UNION.height) * 100}%`,
                      }}
                    >
                      <g opacity={highlight && highlight.floor === floor ? 0.45 : 1}>
                        {routeLines
                          .filter((line) => line.floor === floor)
                          .map((line) => (
                            <RouteLine
                              key={line.stationPoints.join(';')}
                              points={line.stationPoints}
                              nonScaling
                            />
                          ))}
                      </g>
                      {highlight && highlight.floor === floor && highlight.points.length > 1 && (
                        <RouteLine
                          points={highlight.points.map((point) => toStationPoint(floor, point))}
                          nonScaling
                        />
                      )}
                      {transferPoints.filter((item) => item.floor === floor).map((item) => {
                        const glyph = CONNECTOR_GLYPHS[item.connector];
                        const [cx, cy] = item.stationPoint;
                        const radius = UNION.width / 90;
                        return (
                          <g key={`${item.role}-${cx}-${cy}`}>
                            <title>{`${glyph.name} ${item.role === 'board' ? '탑승' : '하차'} · ${FLOOR_LABELS[item.toFloor]}`}</title>
                            <circle cx={cx} cy={cy} r={radius} fill={glyph.color} stroke="#fff"
                              strokeWidth={radius / 4} />
                            <text x={cx} y={cy} dy="0.35em" textAnchor="middle" fontSize={radius * 1.2}
                              fontWeight={700} fill="#fff">{glyph.text}</text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                  <span className="absolute top-1.5 right-1.5 rounded-xs bg-surface px-1.5 text-map-label text-brand-press shadow-float">
                    {floor}
                  </span>
                  {destination && floor === destination.floor && (
                    <span
                      ref={destinationAnchorRef}
                      aria-hidden
                      className="absolute size-0"
                      style={(() => {
                        const [px, py] = toStationPoint(floor, destination.point);
                        return {
                          left: toPercent(px, UNION.x, UNION.width),
                          top: toPercent(py, UNION.y, UNION.height),
                        };
                      })()}
                    />
                  )}
                  {start && floor === ROUTE_FLOOR && (
                    <span
                      ref={startAnchorRef}
                      aria-hidden
                      className="absolute size-0"
                      style={{
                        left: toPercent(start.point[0], UNION.x, UNION.width),
                        top: toPercent(start.point[1], UNION.y, UNION.height),
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {start && (
        <span
          ref={startMarkerRef}
          aria-hidden
          // 위치는 렌더 뒤 기준점에서 읽어 넣는다. 읽기 전에는 숨겨 둔다.
          className="pointer-events-none invisible absolute flex -translate-x-1/2 -translate-y-3 flex-col items-center gap-1"
        >
          <RouteEndpoint type="start" />
          <MapLabel label={start.label} variant="start" />
        </span>
      )}
      {destination && (
        <span
          ref={destinationMarkerRef}
          aria-hidden
          className="pointer-events-none invisible absolute flex -translate-x-3 -translate-y-1/2 items-center gap-1.5"
        >
          <RouteEndpoint type="end" />
          <MapLabel label={destination.label} variant="strong" />
        </span>
      )}
      <p className="pointer-events-none absolute top-[78px] left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface/90 px-2.5 py-1 text-note whitespace-nowrap text-ink-mute shadow-float">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0 fill-none stroke-brand-press stroke-[1.5]">
          <path d="M2 8h12M5 5 2 8l3 3m6-6 3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        손으로 돌려보세요
      </p>
      <div className="absolute inset-x-5 bottom-4 flex items-center justify-between gap-3">
        {toolbarStart}
        <p aria-live="polite" className="text-note text-ink-sub">
          {`${FLOOR_LABELS[selectedFloor]} 보기`}
        </p>
        <RecenterControl onRecenter={reset} />
      </div>
    </div>
  );
}

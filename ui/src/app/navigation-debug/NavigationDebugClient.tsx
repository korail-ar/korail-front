'use client';

import { useMemo, useState } from 'react';

import StationMap3D from '@/components/StationMap3D/StationMap3D';
import generatedGraph from '@/data/navigation/graph.generated.json';
import facilities from '@/data/navigation/facilities.generated.json';
import legacyGraph from '@/data/navigation/legacy/graph.generated.json';
import legacySpatial from '@/data/navigation/legacy/spatial.generated.json';

import { FLOOR_PLANS, MAP_VIEWBOXES } from '@/lib/station/data';
import { fromStationPoint, routeFloorPolylines } from '@/lib/station/floorCoordinates';
import { compareGraphAndGrid } from '@/lib/station/gridAudit';
import { validateNavigationGraph } from '@/lib/station/graphValidation';
import {
  findNavigationRoute, routingEdgeIds, type FloorRouteSegment, type TravelMode,
} from '@/lib/station/navigation';
import { floorSpatialData } from '@/lib/station/spatial';
import type { MapPoint } from '@/lib/station/types';

type Floor = '1F' | '2F' | '3F' | '4F';
type Layer = 'plan' | 'edges' | 'nodes' | 'areas' | 'entrances' | 'links'
  | 'shortest' | 'simple' | 'grid' | 'verify' | 'legacy' | 'view3d';

interface Edge {
  id: string; source: string; target: string; type: 'SKELETON' | 'ACCESS';
  sourceType: string; geometrySvg: MapPoint[]; routingEnabled: boolean;
  clearanceM: number | null; collision: string[] | null;
}
interface Node { id: string; x: number; y: number; kind: string; label?: string | null }
interface LinkEnd { sourceGraphNodeId?: string | null; targetGraphNodeId?: string | null;
  sourceMarkerId?: string; targetMarkerId?: string; connection: string | null }
interface Link {
  id: string; kind: string; direction: string; routingEnabled: boolean;
  disabledReasons?: string[]; from: LinkEnd & { sourceFloor: string };
  to: LinkEnd & { targetFloor: string };
}
const graph = generatedGraph as unknown as {
  floors: Record<Floor, { nodes: Node[]; edges: Edge[]; addedNodes: string[];
    addedEdges: string[]; sourceCounts: { nodes: number; edges: number } }>;
  verticalLinks: Link[];
  unmappedFacilities: { placeId: number; name: string; marker: string | null; reason: string }[];
  issues: { floor: string; severity: string; code: string; reference: string; detail: string }[];
};
const legacy = legacyGraph as unknown as {
  floors: Record<Floor, { edges: { id: string; geometrySvg: MapPoint[] }[] }>;
};
const legacyViewBoxes = legacySpatial.floors as unknown as Record<Floor, { viewBox: number[] }>;

const FLOOR_IDS: Floor[] = ['1F', '2F', '3F', '4F'];
const LAYER_LABELS: Record<Layer, string> = {
  plan: '원본 평면도', edges: '신규 Skeleton Graph', nodes: 'Node', areas: '공간·장애물',
  entrances: '시설 출입 노드', links: '층간 연결 지점', shortest: '최단 경로', simple: '간단 경로',
  grid: '독립 Grid A*', verify: '검증 필요 위치', legacy: '기존 그래프 비교(구 지도)',
  view3d: '3D 경로 미리보기',
};
const DEFAULT_LAYERS: Record<Layer, boolean> = {
  plan: true, edges: true, nodes: false, areas: false, entrances: true, links: true,
  shortest: true, simple: true, grid: false, verify: true, legacy: false, view3d: false,
};
// 검증 상태 색: 확정 불가(빨강), 이번에 추가한 추정 접근(주황), 여유 폭 부족(노랑)
const COLORS = {
  walk: '#2778c4', access: '#16a34a', unverified: '#dc2626', added: '#f97316',
  clearance: '#eab308', shared: '#7c3aed', link: '#0f766e',
};
const START = (generatedGraph.startPoints as Record<string, { node: string }>).concourse.node;
const PRESETS: { label: string; start: string; destination: string; mode?: TravelMode }[] = [
  { label: '3층 맞이방 → 마루노바', start: `3F:${START}`, destination: '3F:3F_EDIT_N_mx1iprnz_30riu' },
  { label: '3층 맞이방 → 남측 화장실(공용 입구)', start: `3F:${START}`, destination: '3F:3F_EDIT_N_mx1isocw_xq5ip' },
  { label: '3층 맞이방 → 대전역약국', start: `3F:${START}`, destination: '3F:3F_EDIT_N_mx1iqymq_e21wb' },
  { label: '3층 → 4층 틈새라면', start: `3F:${START}`, destination: '4F:4F_EDIT_N_mx2wzrff_eqcuw' },
  { label: '3층 → 4층 틈새라면(접근성)', start: `3F:${START}`, destination: '4F:4F_EDIT_N_mx2wzrff_eqcuw', mode: 'ACCESSIBLE' },
  { label: '3층 → 1층 섬섬옥수', start: `3F:${START}`, destination: '1F:1F_EDIT_N_mx2x4hvz_jr5d3' },
  { label: '2층 서측 → 2층 동측(층간 경유)', start: '2F:2F_SK_N003', destination: '2F:2F_EDIT_N_mx2x0tsh_s364h' },
];

function path(points: readonly MapPoint[]): string {
  return points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
}

function floorSegments(route: ReturnType<typeof findNavigationRoute>, floor: Floor) {
  return route?.floorSegments.filter((segment): segment is FloorRouteSegment =>
    segment.kind === 'floor' && segment.floor === floor) ?? [];
}

function metric(value: number | null | undefined, suffix = ''): string {
  return value === null || value === undefined ? '확인 불가' : `${value.toFixed(1)}${suffix}`;
}

function areaColor(type: string): string {
  if (type === 'FACILITY') return '#ff6b6b55';
  if (type === 'WALKABLE_AREA') return '#3fc0aa22';
  return '#aa66ff55';
}

function edgeColor(edge: Edge, added: Set<string>, verify: boolean): string {
  if (verify && (!edge.routingEnabled || edge.collision)) return COLORS.unverified;
  if (verify && added.has(edge.id)) return COLORS.added;
  if (verify && edge.type === 'SKELETON' && edge.clearanceM !== null && edge.clearanceM < 0.3) {
    return COLORS.clearance;
  }
  return edge.type === 'ACCESS' ? COLORS.access : COLORS.walk;
}

export default function NavigationDebugClient() {
  const [floor, setFloor] = useState<Floor>('3F');
  const [start, setStart] = useState(PRESETS[0].start);
  const [destination, setDestination] = useState(PRESETS[0].destination);
  const [mode, setMode] = useState<TravelMode>('NORMAL');
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const validation = useMemo(() => validateNavigationGraph(), []);
  const routable = useMemo(() => routingEdgeIds(), []);
  const shortest = useMemo(() => findNavigationRoute(start, destination,
    { mode, strategy: 'SHORTEST' }), [start, destination, mode]);
  const simple = useMemo(() => findNavigationRoute(start, destination,
    { mode, strategy: 'SIMPLE' }), [start, destination, mode]);
  const grid = useMemo(() => (layers.grid && start.split(':')[0] === destination.split(':')[0]
    ? compareGraphAndGrid(start, destination) : null), [layers.grid, start, destination]);
  // 2D 구간 좌표와 3D 좌표를 되돌린 값이 같으면 두 지도가 같은 경로 형상을 쓴다.
  const sameGeometry = useMemo(() => routeFloorPolylines(simple).every((line) =>
    line.stationPoints.every((point, index) => {
      const back = fromStationPoint(line.floor, point);
      return Math.abs(back[0] - line.points[index][0]) < 1e-6
        && Math.abs(back[1] - line.points[index][1]) < 1e-6;
    })), [simple]);
  const spatial = floorSpatialData(floor);
  const plan = FLOOR_PLANS[floor];
  const [vbX, vbY, width, height] = MAP_VIEWBOXES[floor];
  const floorGraph = graph.floors[floor];
  const added = new Set([...floorGraph.addedEdges, ...floorGraph.addedNodes]);
  const issues = validation.issues.filter((issue) => issue.reference.startsWith(`${floor}:`));
  const importIssues = graph.issues.filter((issue) => issue.floor === floor);
  const links = graph.verticalLinks.flatMap((link) => [
    { link, floor: link.from.sourceFloor, node: link.from.sourceGraphNodeId,
      marker: link.from.sourceMarkerId, how: link.from.connection },
    { link, floor: link.to.targetFloor, node: link.to.targetGraphNodeId,
      marker: link.to.targetMarkerId, how: link.to.connection },
  ]).filter((end) => end.floor === floor);
  const nodeById = new Map(floorGraph.nodes.map((node) => [node.id, node]));
  const nodes = FLOOR_IDS.flatMap((id) => graph.floors[id].nodes.map((node) => ({
    id: `${id}:${node.id}`, label: `${id} ${node.label ?? node.id}`,
  })));
  const legacyBox = legacyViewBoxes[floor].viewBox;
  const counts = FLOOR_IDS.map((id) => ({
    id, ...graph.floors[id].sourceCounts,
    routed: graph.floors[id].edges.filter((edge) => edge.routingEnabled).length,
    added: graph.floors[id].addedEdges.length,
  }));

  const choose = (preset: (typeof PRESETS)[number]) => {
    setStart(preset.start);
    setDestination(preset.destination);
    setMode(preset.mode ?? 'NORMAL');
    setFloor(preset.start.split(':')[0] as Floor);
  };
  const exportJson = () => {
    const payload = {
      generatedAt: new Date().toISOString(), start, destination, mode,
      graphValidation: validation, shortest, simple, grid, sameGeometry,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'daejeon-navigation-validation.json';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    // 앱의 휴대폰 폭 프레임(max-w-md) 밖에서 화면 전체를 쓰는 개발 전용 페이지다.
    <main style={{ position: 'fixed', inset: 0, overflow: 'auto', zIndex: 50, background: '#fff',
      padding: 24, fontFamily: 'sans-serif', color: '#22314A' }}>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>대전역 경로 검증 · 개발 전용</h1>
      <p><a href="/navigation-debug/editor">1층 Skeleton 편집하기 →</a></p>
      <p>
        사용자 수정 Skeleton Graph 기준입니다. 현장 확인 전 추정값입니다. 탐색 간선 {routable.length}개 ·
        기존 동일 층 간선 재사용 <strong>{validation.legacyEdgeReuse.length}개</strong> ·
        2D/3D 경로 형상 {sameGeometry ? '일치' : <strong style={{ color: COLORS.unverified }}>불일치</strong>}
      </p>
      <table style={{ fontSize: 13, marginBottom: 12 }}>
        <thead><tr><th>층</th><th>원본 Node</th><th>원본 Edge</th><th>탐색 Edge</th><th>추가 접근 Edge</th></tr></thead>
        <tbody>{counts.map((row) => <tr key={row.id}><td>{row.id}</td><td>{row.nodes}</td>
          <td>{row.edges}</td><td>{row.routed}</td><td>{row.added}</td></tr>)}</tbody>
      </table>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBlock: 16 }}>
        <label htmlFor="debug-start">출발 노드
          <select id="debug-start" value={start} onChange={(event) => setStart(event.target.value)}>
            {nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
          </select>
        </label>
        <label htmlFor="debug-destination">목적지 노드
          <select id="debug-destination" value={destination}
            onChange={(event) => setDestination(event.target.value)}>
            {nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
          </select>
        </label>
        <label htmlFor="debug-mode">이동 방식
          <select id="debug-mode" value={mode}
            onChange={(event) => setMode(event.target.value as TravelMode)}>
            <option value="NORMAL">일반</option>
            <option value="ACCESSIBLE">접근성(승강기만)</option>
          </select>
        </label>
        <button type="button" onClick={exportJson}>검증 결과 JSON 내보내기</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {FLOOR_IDS.map((id) => <button key={id} type="button" onClick={() => setFloor(id)}
          aria-pressed={floor === id}>{id}</button>)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 8 }}>
        {(Object.keys(LAYER_LABELS) as Layer[]).map((layer) => (
          <label key={layer} htmlFor={`layer-${layer}`}>
            <input id={`layer-${layer}`} type="checkbox" checked={layers[layer]}
              onChange={(event) => setLayers({ ...layers, [layer]: event.target.checked })} />
            {LAYER_LABELS[layer]}
          </label>
        ))}
      </div>
      <p style={{ fontSize: 13 }}>
        <span style={{ color: COLORS.walk }}>■ 보행</span> · <span style={{ color: COLORS.access }}>■ 시설 접근</span> ·
        <span style={{ color: COLORS.added }}> ■ 이번에 추가한 추정 접근</span> ·
        <span style={{ color: COLORS.unverified }}> ■ 충돌·비활성</span> ·
        <span style={{ color: COLORS.clearance }}> ■ 여유 폭 0.3m 미만</span> ·
        <span style={{ color: COLORS.shared }}> ● 공용 출입구</span> ·
        <span style={{ color: COLORS.link }}> ◆ 층간 연결(속이 빈 표시는 미사용)</span>
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(270px, 1fr)',
        gap: 20, alignItems: 'start' }}>
        <div>
          <svg viewBox={`${vbX} ${vbY} ${width} ${height}`} role="img"
            aria-label={`${floor} 개정 평면도와 사용자 Skeleton Graph`}
            style={{ width: '100%', border: '1px solid #C0C5CD', background: '#fff' }}>
            {layers.plan && <image href={plan.src} x={0} y={0} width={plan.width}
              height={plan.height} />}
            {layers.areas && spatial?.areas.map((area) => <polygon key={area.id}
              points={area.polygon.map(([x, y]) => `${x},${y}`).join(' ')}
              fill={areaColor(area.type)} stroke="#555" strokeWidth="1" />)}
            {layers.edges && floorGraph.edges.map((edge) => <path key={edge.id}
              d={path(edge.geometrySvg)} fill="none"
              stroke={selectedEdge === edge.id ? '#f00' : edgeColor(edge, added, layers.verify)}
              strokeWidth={selectedEdge === edge.id ? 7 : 2.5}
              strokeDasharray={edge.routingEnabled ? undefined : '6 4'}
              onClick={() => setSelectedEdge(edge.id)} />)}
            {layers.nodes && floorGraph.nodes.map((node) => <g key={node.id}>
              <circle cx={node.x} cy={node.y} r="3" fill="#162b4d" />
              <text x={node.x + 5} y={node.y - 5} fontSize="8">{node.id.replace(`${floor}_`, '')}</text>
            </g>)}
            {layers.entrances && facilities.facilities.flatMap((item) => item.entrances
              .filter((entrance) => item.floor === floor && entrance.position)
              .map((entrance) => <circle key={entrance.id} cx={entrance.position[0]}
                cy={entrance.position[1]} r={entrance.kind === 'SHARED_ENTRANCE' ? 7 : 4}
                fill={entrance.kind === 'SHARED_ENTRANCE' ? COLORS.shared : '#c45a00'} />))}
            {layers.links && links.map((end) => {
              const node = end.node ? nodeById.get(end.node) : undefined;
              if (!node) return null;
              return <rect key={`${end.link.id}-${end.marker}`} x={node.x - 6} y={node.y - 6}
                width="12" height="12" transform={`rotate(45 ${node.x} ${node.y})`}
                fill={end.link.routingEnabled ? COLORS.link : 'none'} stroke={COLORS.link}
                strokeWidth="2" />;
            })}
            {layers.shortest && floorSegments(shortest, floor).map((segment) => <path
              key={`short-${segment.edgeIds.join('-')}`} d={path(segment.points)} fill="none"
              stroke="#0d975f" strokeWidth="8" strokeDasharray="12 8" opacity={0.7} />)}
            {layers.simple && floorSegments(simple, floor).map((segment) => <path
              key={`simple-${segment.edgeIds.join('-')}`} d={path(segment.points)} fill="none"
              stroke="#e63946" strokeWidth="4" />)}
            {layers.grid && grid && start.startsWith(`${floor}:`) && grid.gridPoints.length > 1
              && <path d={path(grid.gridPoints)} fill="none" stroke="#7d48c6" strokeWidth="3" />}
          </svg>
          {layers.view3d && (
            <div style={{ position: 'relative', height: 420, marginTop: 12, border: '1px solid #C0C5CD' }}>
              <StationMap3D className="h-full" route={simple} />
            </div>
          )}
          {layers.legacy && (
            <>
              <h2>기존 그래프(비교 전용 · 구 web-{floor}-map.svg 좌표 · 경로 탐색에 쓰지 않음)</h2>
              <svg viewBox={legacyBox.join(' ')} role="img" aria-label={`${floor} 기존 그래프`}
                style={{ width: '100%', border: '1px dashed #999', background: '#fff' }}>
                <image href={`/maps/web-${floor}-map.svg`} x={legacyBox[0]} y={legacyBox[1]}
                  width={legacyBox[2]} height={legacyBox[3]} />
                {legacy.floors[floor].edges.filter((edge) => edge.geometrySvg.length > 1)
                  .map((edge) => <path key={edge.id} d={path(edge.geometrySvg)} fill="none"
                    stroke="#999" strokeWidth="2" />)}
              </svg>
            </>
          )}
        </div>
        <aside>
          <h2>경로 비교</h2>
          <table><thead><tr><th>지표</th><th>최단</th><th>간단</th></tr></thead>
            <tbody>
              <tr><td>거리</td><td>{metric(shortest?.metrics.distanceMeters, 'm')}</td>
                <td>{metric(simple?.metrics.distanceMeters, 'm')}</td></tr>
              <tr><td>예상 시간</td><td>{metric(shortest?.metrics.estimatedSeconds, '초')}</td>
                <td>{metric(simple?.metrics.estimatedSeconds, '초')}</td></tr>
              <tr><td>회전</td><td>{shortest?.metrics.turnCount ?? '—'}</td>
                <td>{simple?.metrics.turnCount ?? '—'}</td></tr>
              <tr><td>노드</td><td>{shortest?.originalNodeIds.length ?? '—'}</td>
                <td>{simple?.originalNodeIds.length ?? '—'}</td></tr>
              <tr><td>안내 단계</td><td>{shortest?.metrics.instructionCount ?? '—'}</td>
                <td>{simple?.metrics.instructionCount ?? '—'}</td></tr>
              <tr><td>검증</td><td>{shortest?.verificationStatus ?? '경로 없음'}</td>
                <td>{simple?.verificationStatus ?? '경로 없음'}</td></tr>
            </tbody>
          </table>
          {layers.grid && <p>Grid A*: {grid?.status ?? '층간 비교 불가'} · 거리 {metric(grid?.gridDistanceMeters, 'm')}</p>}
          <h2>검증 경로</h2>
          {PRESETS.map((preset) => <button key={preset.label} type="button"
            onClick={() => choose(preset)}>{preset.label}</button>)}
          <h2>실제 탐색 간선 ({simple?.originalEdgeIds.length ?? 0})</h2>
          <ol style={{ maxHeight: 160, overflow: 'auto', fontSize: 12 }}>
            {simple?.originalEdgeIds.map((id) => <li key={id}>{id}</li>)}
          </ol>
          <h2>충돌·여유 폭 ({importIssues.length})</h2>
          <ul style={{ fontSize: 12 }}>
            {importIssues.map((issue) => <li key={`${issue.reference}-${issue.code}`}>
              <button type="button" onClick={() => setSelectedEdge(issue.reference)}>
                {issue.severity} · {issue.code} · {issue.reference} {issue.detail}
              </button>
            </li>)}
          </ul>
          <h2>층간 연결({floor})</h2>
          <ul style={{ fontSize: 12 }}>
            {links.map((end) => <li key={`${end.link.id}-${end.marker}`}>
              {end.link.routingEnabled ? '사용' : '미사용'} · {end.link.id} · {end.marker} · {end.how ?? '연결 없음'}
              {end.link.disabledReasons && ` — ${end.link.disabledReasons.join(' / ')}`}
            </li>)}
          </ul>
          {floor === '3F' && (
            <>
              <h2>연결되지 않은 시설({graph.unmappedFacilities.length})</h2>
              <ul style={{ fontSize: 12 }}>
                {graph.unmappedFacilities.map((item) => <li key={item.placeId}>
                  {item.placeId} {item.name} — {item.reason}
                </li>)}
              </ul>
            </>
          )}
          <h2>검증 이슈 ({issues.length})</h2>
          <ul style={{ maxHeight: 200, overflow: 'auto', fontSize: 12 }}>
            {issues.map((issue) => <li key={`${issue.reference}-${issue.code}-${issue.message}`}>
              {issue.severity} · {issue.reference} · {issue.code}
            </li>)}
          </ul>
        </aside>
      </div>
    </main>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';

import { FLOOR_PLANS, MAP_VIEWBOXES } from '@/lib/station/data';
import { pointInPolygon, segmentWalkability } from '@/lib/station/spatial';
import type { MapPoint } from '@/lib/station/types';

interface Node { id: string; x: number; y: number; label?: string | null }
interface Edge { id: string; from: string; to: string; type?: string }
interface Area { id: string; type: string; polygon: MapPoint[] }
interface Graph { nodes: Node[]; edges: Edge[] }
type Mode = 'select' | 'node' | 'edge' | 'delete';
type Selection = { kind: 'node' | 'edge'; id: string } | null;
interface SaveResult {
  ok: boolean; errors?: string[]; savedAt?: string;
  counts?: { nodes: number; edges: number; disabled: string[] };
  issues?: { code: string; reference: string; detail: string }[];
  links?: [string, boolean, string | null, string | null, string[] | null][];
}

const FLOOR = '1F';
const SNAP_UNITS = 4;
const MODE_LABELS: Record<Mode, string> = {
  select: '선택·이동', node: '노드 추가(간선 위 클릭 시 분할)', edge: '간선 연결', delete: '삭제',
};
const COLORS = { walk: '#2563eb', entrance: '#16a34a', bad: '#dc2626', pending: '#f97316', node: '#0f172a' };

type LoadedFloor = Graph & { savedAt: string | null; spatial: { areas: Area[] } };

async function fetchFloor(): Promise<LoadedFloor> {
  const response = await fetch('/navigation-debug/editor/data');
  return response.json() as Promise<LoadedFloor>;
}

const STATE_COLORS: Record<string, string> = {
  walk: COLORS.walk, entrance: COLORS.entrance, diagonal: COLORS.bad, blocked: COLORS.bad,
};

function nodeFill(selected: boolean, pending: boolean): string {
  if (pending) return COLORS.pending;
  return selected ? '#facc15' : COLORS.node;
}

const newId = (kind: 'N' | 'E') =>
  `${FLOOR}_EDIT_${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
const round = (value: number) => Math.round(value * 1000) / 1000;

function nearestOnSegment(point: MapPoint, a: MapPoint, b: MapPoint): MapPoint {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length));
  return [a[0] + t * dx, a[1] + t * dy];
}

export default function FloorEditor() {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [history, setHistory] = useState<Graph[]>([]);
  const [mode, setMode] = useState<Mode>('select');
  const [selection, setSelection] = useState<Selection>(null);
  const [pendingNode, setPendingNode] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<SaveResult | null>(null);
  const [showAreas, setShowAreas] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState(() => {
    const [x, y, w, h] = MAP_VIEWBOXES[FLOOR];
    return { x, y, w, h };
  });
  const svgRef = useRef<SVGSVGElement>(null);
  const [pixelWidth, setPixelWidth] = useState(1000);
  const loaded = graph !== null;

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setPixelWidth(entry.contentRect.width || 1000));
    observer.observe(element);
    return () => observer.disconnect();
  }, [loaded]);
  const drag = useRef<{ kind: 'node' | 'pan'; id?: string; start: MapPoint; view?: typeof view } | null>(null);
  const plan = FLOOR_PLANS[FLOOR];

  const applyLoaded = useCallback((data: LoadedFloor) => {
    setGraph({ nodes: data.nodes, edges: data.edges });
    setAreas(data.spatial.areas);
    setSavedAt(data.savedAt);
    setHistory([]);
    setDirty(false);
  }, []);
  const load = useCallback(
    () => fetchFloor().then(applyLoaded),
    [applyLoaded],
  );

  useEffect(() => {
    fetchFloor().then(applyLoaded).catch(() => setMessage('데이터를 불러오지 못했습니다.'));
  }, [applyLoaded]);

  const commit = useCallback((next: Graph, note = '') => {
    setHistory((previous) => (graph ? [...previous.slice(-49), graph] : previous));
    setGraph(next);
    setDirty(true);
    setMessage(note);
  }, [graph]);

  const undo = useCallback(() => {
    setHistory((previous) => {
      if (!previous.length) return previous;
      setGraph(previous[previous.length - 1]);
      setMessage('되돌렸습니다.');
      return previous.slice(0, -1);
    });
  }, []);

  const removeSelection = useCallback(() => {
    if (!graph || !selection) return;
    if (selection.kind === 'edge') {
      commit({ ...graph, edges: graph.edges.filter((edge) => edge.id !== selection.id) },
        `${selection.id} 간선을 지웠습니다.`);
    } else {
      commit({
        nodes: graph.nodes.filter((node) => node.id !== selection.id),
        edges: graph.edges.filter((edge) => edge.from !== selection.id && edge.to !== selection.id),
      }, `${selection.id} 노드와 연결 간선을 지웠습니다.`);
    }
    setSelection(null);
  }, [commit, graph, selection]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).tagName === 'INPUT') return;
      if ((event.metaKey || event.ctrlKey) && event.key === 'z') {
        event.preventDefault();
        undo();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        removeSelection();
      } else if (event.key === 'Escape') {
        setPendingNode(null);
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [removeSelection, undo]);

  if (!graph) return <main style={{ padding: 24 }}>{message || '불러오는 중…'}</main>;

  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  // Map units per screen pixel: node dots and click areas keep a fixed on-screen size.
  const unit = view.w / pixelWidth;
  const degree = new Map<string, number>();
  graph.edges.forEach((edge) => {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  });
  const rooms = areas.filter((area) => area.type === 'FACILITY' || area.type === 'VERTICAL_CONNECTOR');
  const roomOf = (point: MapPoint) => rooms.find((room) => pointInPolygon(point, room.polygon));

  const edgeState = (edge: Edge): 'walk' | 'entrance' | 'diagonal' | 'blocked' => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) return 'blocked';
    if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) return 'diagonal';
    const end = [a, b].find((node) => degree.get(node.id) === 1
      && roomOf([node.x, node.y]));
    const target = end ? roomOf([end.x, end.y])!.id.replace(/(?<=\d)[se]$/, '') : null;
    const status = segmentWalkability(FLOOR, [a.x, a.y], [b.x, b.y], 0, target);
    if (status === 'FAIL') return 'blocked';
    return target ? 'entrance' : 'walk';
  };
  const states = new Map(graph.edges.map((edge) => [edge.id, edgeState(edge)]));
  /** Facility a node sits in (an entrance end may stop inside its own facility). */
  const targetOf = (node: Node) => roomOf([node.x, node.y])?.id.replace(/(?<=\d)[se]$/, '') ?? null;
  const problems = graph.edges.filter((edge) => {
    const state = states.get(edge.id);
    return state === 'diagonal' || state === 'blocked';
  });

  const toSvg = (event: { clientX: number; clientY: number }): MapPoint => {
    const svg = svgRef.current!;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(svg.getScreenCTM()!.inverse());
    return [local.x, local.y];
  };

  /** Snap to the x or y of a nearby node so new lines stay axis-aligned. */
  const snap = ([x, y]: MapPoint, ignore?: string): MapPoint => {
    let sx = x;
    let sy = y;
    graph.nodes.forEach((node) => {
      if (node.id === ignore) return;
      if (Math.abs(node.x - x) < SNAP_UNITS) sx = node.x;
      if (Math.abs(node.y - y) < SNAP_UNITS) sy = node.y;
    });
    return [round(sx), round(sy)];
  };

  const edgeAt = (point: MapPoint) => graph.edges.find((edge) => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) return false;
    const near = nearestOnSegment(point, [a.x, a.y], [b.x, b.y]);
    return Math.hypot(near[0] - point[0], near[1] - point[1]) < 6 * unit;
  });

  const clickNode = (node: Node) => {
    if (mode === 'delete') {
      commit({
        nodes: graph.nodes.filter((item) => item.id !== node.id),
        edges: graph.edges.filter((edge) => edge.from !== node.id && edge.to !== node.id),
      }, `${node.id} 노드와 연결 간선을 지웠습니다.`);
      return;
    }
    if (mode === 'edge') {
      if (!pendingNode) {
        setPendingNode(node.id);
        setMessage('연결할 두 번째 노드를 누르세요.');
        return;
      }
      const a = byId.get(pendingNode)!;
      setPendingNode(null);
      if (a.id === node.id) return;
      if (graph.edges.some((edge) => [edge.from, edge.to].sort().join() === [a.id, node.id].sort().join())) {
        setMessage('이미 연결된 노드입니다.');
        return;
      }
      let { nodes } = graph;
      let note = '간선을 추가했습니다.';
      if (Math.abs(a.x - node.x) > 0.01 && Math.abs(a.y - node.y) > 0.01) {
        // Move a node that has no edges yet onto the nearer axis so the new edge stays straight.
        const free = [node, a].find((item) => !degree.get(item.id));
        if (!free) {
          // Both nodes already carry edges: join them with one corner (ㄱ shape) that avoids obstacles.
          const corner = ([[a.x, node.y], [node.x, a.y]] as MapPoint[]).find((point) =>
            [a, node].every((end) => segmentWalkability(FLOOR, [end.x, end.y], point, 0,
              targetOf(end)) !== 'FAIL'));
          if (!corner) {
            setMessage('두 노드를 수평·수직 선으로 이으면 장애물을 지나서 연결하지 않았습니다. 중간에 노드를 추가해 나눠서 연결하세요.');
            return;
          }
          const bend: Node = { id: newId('N'), x: round(corner[0]), y: round(corner[1]) };
          commit({
            nodes: [...graph.nodes, bend],
            edges: [...graph.edges, { id: newId('E'), from: a.id, to: bend.id },
              { id: newId('E'), from: bend.id, to: node.id }],
          }, '수평·수직이 맞지 않아 꺾이는 점을 하나 넣고 연결했습니다.');
          return;
        }
        const other = free === node ? a : node;
        const alignX = Math.abs(free.x - other.x) <= Math.abs(free.y - other.y);
        const moved = alignX ? { ...free, x: other.x } : { ...free, y: other.y };
        nodes = graph.nodes.map((item) => (item.id === free.id ? moved : item));
        note = `새 노드를 ${alignX ? '세로' : '가로'}로 맞춰 옮기고 간선을 추가했습니다.`;
      }
      commit({ nodes, edges: [...graph.edges, { id: newId('E'), from: a.id, to: node.id }] }, note);
      return;
    }
    setSelection({ kind: 'node', id: node.id });
  };

  const clickEdge = (edge: Edge, point: MapPoint) => {
    if (mode === 'delete') {
      commit({ ...graph, edges: graph.edges.filter((item) => item.id !== edge.id) },
        `${edge.id} 간선을 지웠습니다.`);
      return;
    }
    if (mode === 'node') {
      const a = byId.get(edge.from)!;
      const b = byId.get(edge.to)!;
      const nearest = nearestOnSegment(point, [a.x, a.y], [b.x, b.y]);
      const [x, y] = [round(nearest[0]), round(nearest[1])];
      const node: Node = { id: newId('N'), x, y };
      commit({
        nodes: [...graph.nodes, node],
        edges: [...graph.edges.filter((item) => item.id !== edge.id),
          { ...edge, id: `${edge.id}__S1`, to: node.id }, { ...edge, id: `${edge.id}__S2`, from: node.id }],
      }, `${edge.id}를 나누고 노드를 추가했습니다.`);
      return;
    }
    if (mode === 'select') setSelection({ kind: 'edge', id: edge.id });
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const point = toSvg(event);
    const target = (event.target as Element).getAttribute('data-node');
    if (target && mode === 'select') {
      drag.current = { kind: 'node', id: target, start: point };
      setSelection({ kind: 'node', id: target });
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      return;
    }
    if (target) return;
    const edge = edgeAt(point);
    if (edge) {
      clickEdge(edge, point);
      return;
    }
    if (mode === 'node') {
      const [x, y] = snap(point);
      commit({ ...graph, nodes: [...graph.nodes, { id: newId('N'), x, y }] },
        `노드를 추가했습니다 (${x}, ${y}).`);
      return;
    }
    setSelection(null);
    drag.current = { kind: 'pan', start: [event.clientX, event.clientY], view };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const { current } = drag;
    if (!current) return;
    if (current.kind === 'pan' && current.view) {
      const scale = current.view.w / svgRef.current!.clientWidth;
      setView({ ...current.view, x: current.view.x - (event.clientX - current.start[0]) * scale,
        y: current.view.y - (event.clientY - current.start[1]) * scale });
      return;
    }
    if (current.kind === 'node' && current.id) {
      const [x, y] = snap(toSvg(event), current.id);
      setGraph({ ...graph, nodes: graph.nodes.map((node) => (node.id === current.id
        ? { ...node, x, y } : node)) });
    }
  };

  const onPointerUp = () => {
    const { current } = drag;
    drag.current = null;
    if (current?.kind === 'node' && history[history.length - 1] !== graph) {
      setHistory((previous) => [...previous.slice(-49), graph]);
      setDirty(true);
    }
  };

  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    const [px, py] = toSvg(event);
    const factor = event.deltaY > 0 ? 1.15 : 1 / 1.15;
    setView({ x: px - (px - view.x) * factor, y: py - (py - view.y) * factor,
      w: view.w * factor, h: view.h * factor });
  };

  const save = async () => {
    setResult(null);
    setMessage('저장하고 경로 데이터를 다시 만드는 중…');
    const response = await fetch('/navigation-debug/editor/data', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(graph),
    });
    const data = await response.json() as SaveResult;
    setResult(data);
    if (data.ok) {
      setSavedAt(data.savedAt ?? null);
      setDirty(false);
      setMessage('저장했습니다. /navigation-debug 1F에서 경로를 확인할 수 있습니다.');
    } else {
      setMessage('저장하지 못했습니다. 아래 오류를 확인하세요.');
    }
  };

  const selectedNode = selection?.kind === 'node' ? byId.get(selection.id) : undefined;
  const setSelectedCoordinate = (axis: 'x' | 'y', value: number) => {
    if (!selectedNode || !Number.isFinite(value)) return;
    commit({ ...graph, nodes: graph.nodes.map((node) => (node.id === selectedNode.id
      ? { ...node, [axis]: round(value) } : node)) });
  };

  return (
    <main style={{ position: 'fixed', inset: 0, zIndex: 50, background: '#fff', display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr) 320px', fontFamily: 'sans-serif', color: '#22314A' }}>
      <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        role="application" aria-label="1층 Skeleton 편집"
        style={{ width: '100%', height: '100%', background: '#f8fafc', touchAction: 'none',
          cursor: mode === 'select' ? 'grab' : 'crosshair' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onWheel={onWheel}>
        <image href={plan.src} x={0} y={0} width={plan.width} height={plan.height} />
        {showAreas && areas.map((area) => <polygon key={area.id}
          points={area.polygon.map(([x, y]) => `${x},${y}`).join(' ')}
          fill={area.type === 'WALKABLE_AREA' ? '#22c55e18' : '#ef444433'} stroke="#64748b"
          strokeWidth={0.5} />)}
        {graph.edges.map((edge) => {
          const a = byId.get(edge.from);
          const b = byId.get(edge.to);
          if (!a || !b) return null;
          const state = states.get(edge.id);
          const color = STATE_COLORS[state ?? 'blocked'];
          const selected = selection?.kind === 'edge' && selection.id === edge.id;
          return <line key={edge.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color}
            strokeWidth={selected ? 5 : 2.5} strokeDasharray={state === 'diagonal' || state === 'blocked' ? '5 3' : undefined}
            vectorEffect="non-scaling-stroke" />;
        })}
        {graph.nodes.map((node) => {
          const selected = selection?.kind === 'node' && selection.id === node.id;
          const pending = pendingNode === node.id;
          return <g key={node.id}>
            <circle cx={node.x} cy={node.y} r={(selected || pending ? 6 : 4) * unit}
              fill={nodeFill(selected, pending)} stroke="#fff" strokeWidth={1.5 * unit} />
            {/* Transparent, larger click target (about 20px wide on screen) */}
            <circle data-node={node.id} cx={node.x} cy={node.y} r={10 * unit} fill="transparent"
              style={{ cursor: 'pointer' }}
              onClick={(event) => { event.stopPropagation(); clickNode(node); }} />
          </g>;
        })}
      </svg>
      <aside style={{ borderLeft: '1px solid #cbd5e1', padding: 16, overflow: 'auto', fontSize: 14,
        display: 'grid', gap: 12, alignContent: 'start' }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>1층 Skeleton 편집</h1>
        <p style={{ margin: 0, color: '#475569' }}>
          노드 {graph.nodes.length} · 간선 {graph.edges.length}
          {savedAt ? ` · 마지막 저장 ${new Date(savedAt).toLocaleString('ko-KR')}` : ' · 원본 JSON 기준'}
          {dirty && ' · 저장 안 한 변경 있음'}
        </p>
        <fieldset style={{ display: 'grid', gap: 4, border: '1px solid #e2e8f0', padding: 8 }}>
          <legend>도구</legend>
          {(Object.keys(MODE_LABELS) as Mode[]).map((item) => (
            <label key={item} htmlFor={`mode-${item}`}>
              <input id={`mode-${item}`} type="radio" name="mode" checked={mode === item}
                onChange={() => { setMode(item); setPendingNode(null); }} /> {MODE_LABELS[item]}
            </label>
          ))}
        </fieldset>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={undo} disabled={!history.length}>되돌리기 (⌘Z)</button>
          <button type="button" onClick={removeSelection} disabled={!selection}>선택 삭제 (Delete)</button>
          <button type="button" onClick={() => { load().catch(() => undefined); setMessage('저장된 상태로 돌아갔습니다.'); }}>
            저장된 상태로
          </button>
          <button type="button" onClick={() => setView({ x: 350, y: 1530, w: 720, h: 360 })}>서측 건물 보기</button>
          <button type="button" onClick={() => setView({ x: 720, y: 90, w: 280, h: 300 })}>동측 건물 보기</button>
          <label htmlFor="show-areas">
            <input id="show-areas" type="checkbox" checked={showAreas}
              onChange={(event) => setShowAreas(event.target.checked)} /> 장애물 표시
          </label>
        </div>
        {selectedNode && (
          <div style={{ display: 'grid', gap: 4 }}>
            <strong style={{ fontSize: 12, wordBreak: 'break-all' }}>{selectedNode.id}</strong>
            <label htmlFor="node-x">x <input id="node-x" type="number" step="0.1" value={selectedNode.x}
              onChange={(event) => setSelectedCoordinate('x', Number(event.target.value))} /></label>
            <label htmlFor="node-y">y <input id="node-y" type="number" step="0.1" value={selectedNode.y}
              onChange={(event) => setSelectedCoordinate('y', Number(event.target.value))} /></label>
          </div>
        )}
        {selection?.kind === 'edge' && <strong style={{ fontSize: 12, wordBreak: 'break-all' }}>{selection.id}</strong>}
        <p role="status" style={{ margin: 0, minHeight: 20, padding: message ? 8 : 0,
          background: message ? '#ecfeff' : undefined, borderRadius: 6, color: '#0f766e' }}>{message}</p>
        <div style={{ fontSize: 13 }}>
          <span style={{ color: COLORS.walk }}>━ 보행</span> · <span style={{ color: COLORS.entrance }}>━ 시설 진입</span> ·
          <span style={{ color: COLORS.bad }}> ┅ 사선·장애물 통과</span>
        </div>
        <div>
          <strong>확인 필요 {problems.length}건</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 12 }}>
            {problems.map((edge) => <li key={edge.id}>
              <button type="button" onClick={() => setSelection({ kind: 'edge', id: edge.id })}>
                {edge.id} · {states.get(edge.id) === 'diagonal' ? '사선' : '장애물 통과'}
              </button>
            </li>)}
          </ul>
        </div>
        <button type="button" onClick={() => { save().catch(() => setMessage('저장 중 오류가 났습니다.')); }}
          disabled={!dirty} style={{ padding: '10px 12px', fontWeight: 700 }}>
          저장하고 경로 데이터 다시 만들기
        </button>
        {result && (
          <div style={{ fontSize: 12, display: 'grid', gap: 6 }}>
            {result.errors?.map((error) => <div key={error} style={{ color: COLORS.bad }}>{error}</div>)}
            {result.counts && <div>탐색 노드 {result.counts.nodes} · 간선 {result.counts.edges}
              {result.counts.disabled.length ? ` · 충돌로 제외 ${result.counts.disabled.join(', ')}` : ''}</div>}
            {result.issues?.map((issue) => <div key={issue.reference} style={{ color: COLORS.bad }}>
              {issue.code} {issue.reference} {issue.detail}</div>)}
            {result.links && <ul style={{ margin: 0, paddingLeft: 18 }}>
              {result.links.map(([id, enabled, from, to, reasons]) => <li key={id}>
                {enabled ? '사용' : '미사용'} · {id.replace('VF-', '')}
                {!enabled && reasons ? ` — ${reasons.join(' / ')}` : ` (${from ?? '-'} → ${to ?? '-'})`}
              </li>)}
            </ul>}
          </div>
        )}
        <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
          빈 곳을 끌면 이동, 휠로 확대·축소합니다. 노드를 끌면 가까운 노드의 x·y(4 단위 이내)에 맞춰집니다.
          사선 간선은 저장되지 않습니다.
        </p>
      </aside>
    </main>
  );
}

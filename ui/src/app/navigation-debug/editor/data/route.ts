import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, 'src/data/navigation/source');
const FLOOR = '1F';
const OVERRIDE = path.join(SOURCE, 'floor-edits', `${FLOOR}.json`);
const run = promisify(execFile);

interface Node { id: string; x: number; y: number; label?: string | null }
interface Edge { id: string; from: string; to: string; type?: string; geometry?: number[][] }

const devOnly = () => process.env.NODE_ENV !== 'development';
const notFound = () => new Response('Not found', { status: 404 });

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, 'utf8')) as T;
}

/** Current 1F: the editor save if any, otherwise the candidate JSON plus user-edits.json. */
export async function GET() {
  if (devOnly()) return notFound();
  const spatial = await readJson<{ floors: Record<string, unknown> }>(
    path.join(ROOT, 'src/data/navigation/spatial.generated.json'));
  let saved: { nodes: Node[]; edges: Edge[]; savedAt: string } | null = null;
  try {
    saved = await readJson(OVERRIDE);
  } catch {
    saved = null;
  }
  if (saved) return Response.json({ ...saved, spatial: spatial.floors[FLOOR] });
  const candidate = await readJson<{ floors: { floor: number; nodes: Node[]; edges: Edge[] }[] }>(
    path.join(SOURCE, 'daejeon-skeleton-final-candidate.json'));
  const edits = await readJson<{ edits: { floor: string; addNodes: Node[]; addEdges: Edge[] }[] }>(
    path.join(SOURCE, 'user-edits.json'));
  const floor = candidate.floors.find((entry) => `${entry.floor}F` === FLOOR)!;
  const extra = edits.edits.filter((edit) => edit.floor === FLOOR);
  return Response.json({
    nodes: [...floor.nodes, ...extra.flatMap((edit) => edit.addNodes)],
    edges: [...floor.edges, ...extra.flatMap((edit) => edit.addEdges)],
    savedAt: null,
    spatial: spatial.floors[FLOOR],
  });
}

/** Save 1F after checking references and axis alignment, then rebuild the routing data. */
export async function POST(request: Request) {
  if (devOnly()) return notFound();
  const body = await request.json() as { nodes: Node[]; edges: Edge[] };
  const nodes = new Map(body.nodes.map((node) => [node.id, node]));
  const errors: string[] = [];
  const pairs = new Set<string>();
  body.nodes.forEach((node) => {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) errors.push(`${node.id}: 좌표 오류`);
  });
  const edges = body.edges.map((edge) => {
    const a = nodes.get(edge.from);
    const b = nodes.get(edge.to);
    if (!a || !b) {
      errors.push(`${edge.id}: 없는 노드 참조`);
      return edge;
    }
    if (edge.from === edge.to) errors.push(`${edge.id}: 자기 연결`);
    if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) errors.push(`${edge.id}: 사선`);
    const pair = [edge.from, edge.to].sort().join('|');
    if (pairs.has(pair)) errors.push(`${edge.id}: 중복 간선`);
    pairs.add(pair);
    return {
      id: edge.id, floor: 1, from: edge.from, to: edge.to,
      type: edge.type ?? 'SKELETON_CANDIDATE', geometry: [[a.x, a.y], [b.x, b.y]],
      distanceM: null, verification: 'UNVERIFIED', bidirectional: true,
    };
  });
  if (errors.length) return Response.json({ ok: false, errors }, { status: 400 });
  const saved = {
    floor: 1, savedAt: new Date().toISOString(),
    nodes: body.nodes.map((node) => ({ id: node.id, floor: 1, x: node.x, y: node.y,
      verification: 'UNVERIFIED', ...(node.label ? { label: node.label } : {}) })),
    edges,
  };
  await fs.mkdir(path.dirname(OVERRIDE), { recursive: true });
  await fs.writeFile(OVERRIDE, `${JSON.stringify(saved, null, 2)}\n`);
  try {
    const { stdout } = await run('python3', ['scripts/import-skeleton-candidate.py'], { cwd: ROOT });
    const summary = JSON.parse(stdout) as {
      counts: Record<string, unknown>; issues: { floor: string }[];
      links: [string, boolean, string | null, string | null, string[] | null][];
    };
    return Response.json({
      ok: true, savedAt: saved.savedAt,
      counts: summary.counts[FLOOR],
      issues: summary.issues.filter((issue) => issue.floor === FLOOR),
      links: summary.links.filter(([id]) => id.includes(FLOOR)),
    });
  } catch (error) {
    return Response.json({ ok: false, errors: [`저장은 됐지만 경로 데이터 생성 실패: ${String(error)}`] },
      { status: 500 });
  }
}

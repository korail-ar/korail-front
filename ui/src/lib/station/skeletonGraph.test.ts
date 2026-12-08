import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import graphData from '@/data/navigation/graph.generated.json';
import source from '@/data/navigation/source/daejeon-skeleton-final-candidate.json';
import userEdits from '@/data/navigation/source/user-edits.json';

import { findNavigationRoute } from './navigation';
import type { MapPoint } from './types';

interface SourceEdge { id: string; from: string; to: string; geometry: MapPoint[] }
interface Edge {
  id: string; source: string; target: string; geometrySvg: MapPoint[];
  routingEnabled: boolean; splitFrom?: string;
}
interface Link {
  id: string; kind: string; direction: string; routingEnabled: boolean;
  from: { sourceFloor: string; sourceGraphNodeId: string | null };
  to: { targetFloor: string; targetGraphNodeId: string | null };
}
const graph = graphData as unknown as {
  sourceSha256: string;
  floors: Record<string, { nodes: { id: string; x: number; y: number }[]; edges: Edge[];
    addedNodes: string[]; addedEdges: string[] }>;
  verticalLinks: Link[];
};
const userEdgeIds = new Set(userEdits.edits.flatMap((edit) => edit.addEdges.map((edge) => edge.id)));
const movedPoints = new Map(userEdits.nodeMoves.flatMap((edit) => edit.moves.map((move) =>
  [`${edit.floor}:${move.from.join(',')}`, move.to] as const)));
const expectedPoint = (floor: string, point: MapPoint): MapPoint =>
  (movedPoints.get(`${floor}:${point.join(',')}`) ?? point) as MapPoint;
// A floor saved from /navigation-debug/editor replaces that floor of the candidate JSON.
const editorFile = (floor: string) => path.join(process.cwd(),
  `src/data/navigation/source/floor-edits/${floor}.json`);
const editedInEditor = (floor: string) => fs.existsSync(editorFile(floor));
const floors = (source.floors as unknown as {
  floor: number; nodes: { id: string; x: number; y: number }[]; edges: SourceEdge[];
}[]).map((entry) => {
  const id = `${entry.floor}F`;
  if (!editedInEditor(id)) return { ...entry, id };
  const saved = JSON.parse(fs.readFileSync(editorFile(id), 'utf8')) as typeof entry;
  return { ...entry, nodes: saved.nodes, edges: saved.edges, id };
});

describe('user skeleton is the single source of truth', () => {
  it.skipIf(['1F', '2F', '3F', '4F'].some(editedInEditor))('keeps the source counts (165 nodes, 167 edges)', () => {
    expect(floors.reduce((sum, floor) => sum + floor.nodes.length, 0)).toBe(165);
    expect(floors.reduce((sum, floor) => sum + floor.edges.length, 0)).toBe(167);
  });

  floors.forEach((floor) => {
    it(`${floor.id}: preserves every user node coordinate and edge geometry`, () => {
      const routed = graph.floors[floor.id];
      const nodes = new Map(routed.nodes.map((node) => [node.id, node]));
      floor.nodes.forEach((node) => {
        const [x, y] = expectedPoint(floor.id, [node.x, node.y]);
        expect(nodes.get(node.id), node.id).toMatchObject({ x, y });
      });
      const edges = new Map(routed.edges.map((edge) => [edge.id, edge]));
      floor.edges.forEach((edge) => {
        const same = edges.get(edge.id);
        if (same) {
          expect(same.geometrySvg, edge.id).toEqual(edge.geometry.map((point) => expectedPoint(floor.id, point)));
          return;
        }
        // An edge split at a connector boarding point keeps its geometry across both parts.
        const parts = routed.edges.filter((item) => item.splitFrom === edge.id);
        expect(parts.length, edge.id).toBeGreaterThan(1);
        const chained: MapPoint[] = [edge.geometry[0]];
        while (chained.length < edge.geometry.length + parts.length - 1) {
          const tail = chained[chained.length - 1];
          const next = parts.find((part) => part.geometrySvg[0][0] === tail[0]
            && part.geometrySvg[0][1] === tail[1]);
          if (!next) break;
          chained.push(...next.geometrySvg.slice(1));
        }
        expect(chained.filter((point, index) => index === 0 || index === chained.length - 1
          || edge.geometry.some((original) => original[0] === point[0] && original[1] === point[1])))
          .toEqual(edge.geometry);
      });
    });

    it(`${floor.id}: restores no deleted edge and adds only documented connector access`, () => {
      const sourceIds = new Set(floor.edges.map((edge) => edge.id));
      const routed = graph.floors[floor.id];
      routed.edges.forEach((edge) => {
        const known = sourceIds.has(edge.id) || (edge.splitFrom && sourceIds.has(edge.splitFrom))
          || routed.addedEdges.includes(edge.id) || userEdgeIds.has(edge.id);
        expect(known, edge.id).toBe(true);
        if (!sourceIds.has(edge.id) && !edge.splitFrom) expect(edge.id).toMatch(/_LINK_|_USER_/);
      });
    });
  });

  floors.forEach((floor) => {
    it(`${floor.id}: creates no access edge along a draft edge the user deleted`, () => {
      const draft = JSON.parse(fs.readFileSync(path.join(process.cwd(),
        `public/station-skeleton/${floor.id}/graph.json`), 'utf8')) as { edges: SourceEdge[] };
      const kept = floor.edges.map((edge) => edge.id);
      const deleted = draft.edges.filter((edge) => !kept.some((id) => id === edge.id
        || id.startsWith(`${edge.id}__`)));
      const overlap = (a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint) => [0, 1].some((fixed) => {
        const free = 1 - fixed;
        if (![b, c, d].every((point) => Math.abs(point[fixed] - a[fixed]) < 1)) return false;
        return Math.min(Math.max(a[free], b[free]), Math.max(c[free], d[free]))
          - Math.max(Math.min(a[free], b[free]), Math.min(c[free], d[free])) > 1;
      });
      graph.floors[floor.id].edges.filter((edge) => graph.floors[floor.id].addedEdges.includes(edge.id)
        && !edge.splitFrom).forEach((edge) => {
        const [a, b] = edge.geometrySvg;
        deleted.forEach((gone) => gone.geometry.slice(1).forEach((point, index) => {
          expect(overlap(a, b, gone.geometry[index], point), `${edge.id} ↔ ${gone.id}`).toBe(false);
        }));
      });
    });
  });

  it('never reads legacy routing data in the router', () => {
    const file = fs.readFileSync(path.join(__dirname, 'navigation.ts'), 'utf8');
    expect(file).not.toMatch(/legacy|local-links/);
    expect(graph.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('vertical links on the user skeleton', () => {
  it('activates only links whose both boarding points are reachable', () => {
    graph.verticalLinks.forEach((link) => {
      if (!link.routingEnabled) return;
      expect(link.from.sourceGraphNodeId, link.id).toBeTruthy();
      expect(link.to.targetGraphNodeId, link.id).toBeTruthy();
      expect(link.direction, link.id).not.toBe('unknown');
    });
    expect(graph.verticalLinks.filter((link) => link.routingEnabled).map((link) => link.id).sort())
      .toEqual([
        'VF-1F-2F-ANTIE-STAIRS', 'VF-1F-2F-TMO-ESCALATOR', 'VF-1F-2F-TMO-STAIRS',
        'VF-1F-3F-EAST-LEFT-STAIRS', 'VF-1F-3F-ELEVATOR-B',
        'VF-2F-3F-CENTRAL-STAIRS', 'VF-2F-3F-WEST-ESCALATOR', 'VF-2F-3F-WEST-STAIRS',
        'VF-3F-4F-ELEVATOR-D', 'VF-3F-4F-NORTH-STAIRS', 'VF-3F-4F-SOUTH-STAIRS',
      ]);
  });

  it('keeps the two 2F walking groups apart on 2F and joins them through 1F', () => {
    const edges = graph.floors['2F'].edges.filter((edge) => edge.routingEnabled);
    const adjacency = new Map<string, string[]>();
    edges.forEach((edge) => {
      adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);
      adjacency.set(edge.target, [...(adjacency.get(edge.target) ?? []), edge.source]);
    });
    const seen = new Set<string>();
    const stack = ['2F_SK_N003'];
    while (stack.length) {
      const node = stack.pop()!;
      if (!seen.has(node)) {
        seen.add(node);
        stack.push(...(adjacency.get(node) ?? []));
      }
    }
    expect(seen.has('2F_EDIT_N_mx2x0tsh_s364h')).toBe(false);
    const route = findNavigationRoute('2F:2F_SK_N003', '2F:2F_EDIT_N_mx2x0tsh_s364h')!;
    expect(route.validation.isValid).toBe(true);
    expect(route.floorSegments.filter((segment) => segment.kind === 'floor')
      .map((segment) => segment.floor)).toEqual(['2F', '1F', '2F']);
  });

  it('routes 3F to 1F through a verified connector and back', () => {
    const down = findNavigationRoute('3F:3F_SK_N022', '1F:1F_EDIT_N_mx2x4hvz_jr5d3')!;
    expect(down.validation.isValid).toBe(true);
    expect(down.floorSegments.some((segment) => segment.kind === 'transfer')).toBe(true);
    expect(findNavigationRoute('1F:1F_EDIT_N_mx2x4hvz_jr5d3', '3F:3F_SK_N022')).not.toBeNull();
  });
});

describe('user-requested edits (2026-11-30)', () => {
  const edges = (floor: string) => graph.floors[floor].edges;

  it('approaches the 4F escalator from its west end', () => {
    const access = edges('4F').find((edge) => edge.id === '4F_LINK_E_4F-P08')!;
    expect(Math.max(...access.geometrySvg.map(([x]) => x))).toBeLessThanOrEqual(306.1);
  });

  it('creates no path south of 예산국수 toward the 1F stairs and escalators', () => {
    expect(edges('1F').some((edge) => edge.id.startsWith('1F_LINK_E_1F-P08'))).toBe(false);
  });

  it.skipIf(editedInEditor('1F'))('extends the existing 1F path to elevator B without a new 아트박스 path', () => {
    expect(edges('1F').some((edge) => edge.id.includes('artbox'))).toBe(false);
    const route = findNavigationRoute('1F:1F_SK_N018', '1F:1F_USER_N_elevatorB_front')!;
    expect(route.validation.isValid).toBe(true);
    expect(route.originalEdgeIds).toContain('1F:1F_USER_E_elevatorB_front');
  });
});

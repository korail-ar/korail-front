"""Import the user-edited skeleton (single source of truth) into the routing data.

Source: src/data/navigation/source/daejeon-skeleton-final-candidate.json
Node coordinates, edge geometry and topology are copied unchanged; nothing is generated,
straightened or merged. This script only:
  * classifies each edge as SKELETON (walking) or ACCESS (ends inside its target facility),
  * checks every edge against the revised plan polygons and reports collisions,
  * maps facilities and vertical connectors to existing entrance nodes,
  * adds a connector access edge only when a straight, collision-free path is found
    (ESTIMATED); otherwise the vertical link stays UNVERIFIED and disabled.
Run from ui/ after build-spatial-data.py: python scripts/import-skeleton-candidate.py
"""

import hashlib
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / 'lib'))
from planar import boundary_distance, check_segment, point_in_polygon, point_segment_distance  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'src/data'
SOURCE = DATA / 'navigation/source/daejeon-skeleton-final-candidate.json'
EDITS = json.loads((DATA / 'navigation/source/user-edits.json').read_text(encoding='utf-8'))
# A floor saved from /navigation-debug/editor replaces that floor of the candidate JSON.
FLOOR_EDITS = DATA / 'navigation/source/floor-edits'
PLANS = ROOT / 'public/station-skeleton'
SPATIAL = json.loads((DATA / 'navigation/spatial.generated.json').read_text(encoding='utf-8'))
LEGACY = json.loads((DATA / 'navigation/legacy/graph.generated.json').read_text(encoding='utf-8'))
LEGACY_STATION = json.loads((DATA / 'navigation/legacy/station3f.generated.json').read_text(encoding='utf-8'))
WALKING_SPEED = LEGACY['method']['walkingSpeedKmh'] * 1000 / 3600
TOUCH = 1.0            # an endpoint this close to a room boundary touches the room
POINT_MATCH = 10.0     # a dead-end node this close to a point marker serves it (~1 m)
ON_EDGE = 3.0          # a boarding point this close to a walking edge lies on it
LINK_ACCESS_MAX = 150  # longest connector access edge created (~15.7 m)
LONG_ACCESS = 95       # longer accesses are listed for field checks (~10 m)
NEAR = 10.0            # a dead-end this close (axis-aligned) in front of a room serves it (~1 m)
CLEARANCE = 3.0        # minimum distance from walls/obstacles for a created access (~0.3 m)

# Legacy links re-read on the revised plans (marker alignment across floors ≤ 0.1 unit).
LINK_ENDPOINTS = {
    'VF-1F-3F-ARTBOX-ESCALATOR': ('1F-P22b', '3F-I16'),
    'VF-1F-3F-EAST-LEFT-STAIRS': ('1F-P23', '3F-P12'),
    'VF-1F-3F-EAST-CENTER-ESCALATOR': ('1F-P11', '3F-P42'),
    'VF-1F-3F-EAST-RIGHT-STAIRS': ('1F-P24', '3F-P52'),
    'VF-1F-3F-ELEVATOR-C': ('1F-P07', '3F-P51'),
    'VF-2F-3F-WEST-STAIRS': ('2F-P06', '3F-I18'),
    'VF-2F-3F-WEST-ESCALATOR': ('2F-P05', '3F-I17'),
    'VF-1F-2F-ANTIE-STAIRS': ('1F-P20', '2F-P08'),
    'VF-1F-3F-ANTIE-OTHER-STAIRS': ('1F-P08', '3F-I13'),
}
# 3F places → revised-plan marker (legacy web-map marker match). Places without a marker
# on the revised plan stay unlocated.
PLACE_MARKERS = {
    1: '3F-P42', 2: '3F-P40', 3: '3F-P07', 4: '3F-N04', 5: '3F-W02', 6: '3F-W03', 7: '3F-E01',
    8: '3F-P01', 9: '3F-N06', 10: '3F-N23', 12: '3F-P49', 13: '3F-N08', 14: '3F-N24',
    15: '3F-E02', 16: '3F-P32', 18: '3F-P02', 20: '3F-N25', 22: '3F-P20', 25: '3F-N12',
    26: '3F-N10', 27: '3F-E03', 29: '3F-P03', 30: '3F-N16', 31: '3F-E04', 32: '3F-P21',
    33: '3F-P50', 34: '3F-P04', 35: '3F-N14', 37: '3F-N17', 38: '3F-N28', 40: '3F-P27',
    41: '3F-N29', 42: '3F-E05', 43: '3F-P16', 44: '3F-P05', 46: '3F-W19', 47: '3F-P11',
    48: '3F-W18', 51: '3F-I14', 52: '3F-E06', 53: '3F-P06', 54: '3F-N11', 55: '3F-N07',
    56: '3F-N05', 57: '3F-N27', 58: '3F-P46', 59: '3F-I12',
}
# Markers drawn outside their room: platform names sit west of the platform passages.
MARKER_ROOM = {'3F-P01': '3F-T01', '3F-P02': '3F-T02', '3F-P03': '3F-T03',
               '3F-P04': '3F-T04', '3F-P05': '3F-T05'}
# Exit and direction markers served by a labelled stub in the user's edit.
LABELLED_STUBS = {'3F-P07': '3F_SK_E040', '3F-P49': '3F_SK_E046', '3F-P50': '3F_SK_E047'}
INACTIVE = {'3F-P06', '3F-E06'}
START_NODES = {'concourse': 'C01', 'east-gate': 'H01', 'west-gate': 'H13', 'ticket-office': 'H08'}
WEB_TO_PLAN_3F = (-79.4, -6.6)


OTHER_FLOOR_PLACE_BASE = {'1F': 1000, '2F': 2000, '4F': 4000}


def web_markers(floor):
    """Keep existing aliases while using names from the current plan."""
    pattern = (r'<g id="([^"]+)" class="marker[^"]*" data-role="([^"]*)"'
               r'[^>]*data-name="([^"]*)"')
    text = (ROOT / f'public/maps/web-{floor}-map.svg').read_text(encoding='utf-8')
    result = {m.group(1): {'role': m.group(2), 'name': m.group(3).replace('&amp;', '&')}
              for m in re.finditer(pattern, text)}
    text = (PLANS / floor / 'original.svg').read_text(encoding='utf-8')
    for match in re.finditer(pattern, text):
        previous = result.get(match.group(1), {}).get('name')
        result[match.group(1)] = {'role': match.group(2), 'name': match.group(3).replace('&amp;', '&'),
                                  'previousName': previous}
    return result


def plan_labels(floor):
    """Facility name texts of the revised plan, words on one baseline joined."""
    text = re.sub(r'<metadata>.*?</metadata>', '',
                  (PLANS / floor / 'original.svg').read_text(encoding='utf-8'), flags=re.S)
    body = text[text.find('<g id="_시설명"'):text.find('<g id="_범례"')]
    words = sorted(((float(x), float(y), t) for x, y, t in re.findall(
        r'translate\(([\d.]+) ([\d.]+)\)"><tspan[^>]*>([^<]*)<', body)), key=lambda w: (round(w[1]), w[0]))
    lines = []
    for x, y, t in words:
        if lines and abs(lines[-1]['y'] - y) < 0.5 and x - lines[-1]['end'] < 30:
            lines[-1]['text'] += t
            lines[-1]['end'] = x + len(t) * 8
        else:
            lines.append({'x': x, 'y': y, 'text': t, 'end': x + len(t) * 8})
    return [{**line, 'text': re.sub(r'\s+', ' ', line['text']).strip()} for line in lines]


def nearest_label(labels, point):
    """A label written just right of (or under) a marker names it."""
    candidates = [(abs(line['y'] - 4 - point[1]) + max(0, line['x'] - point[0] - 12), line['text'])
                  for line in labels if -20 <= line['x'] - point[0] <= 40 and abs(line['y'] - 4 - point[1]) <= 14]
    return min(candidates)[1] if candidates else None


def place_name(kind, web_name, label):
    """Stairs/escalators are named by their icon; the floor range comes from the nearby text."""
    if web_name and re.search(r'\(\d층↔\d층\)', web_name):
        return web_name
    if kind in ('stairs', 'escalator'):
        span = re.search(r'\(\d·\d층\)', f'{label or ""} {web_name or ""}')
        return f'{"계단" if kind == "stairs" else "에스컬레이터"}' + (f' {span.group(0)}' if span else '')
    if web_name and web_name not in ('계단', '에스컬레이터'):
        return web_name
    return label or web_name


def place_category(role, name, kind):
    if '화장실' in name:
        return 'restroom'
    if kind == 'elevator' or '승강기' in name:
        return 'elevator'
    if kind in ('stairs', 'escalator') or role == 'vertical':
        return 'vertical_transport'
    if kind == 'exit' or role == 'exit':
        return 'entrance'
    return 'shop' if role == 'shop' else 'facility'


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def length(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def group_id(room_id):
    """Connector sub-rooms (V18, V18s, V18e / T01, T01s, T01e) form one footprint."""
    return re.sub(r'(?<=\d)[se]$', '', room_id)


def markers(floor):
    root = ET.parse(PLANS / floor / 'original.svg').getroot()
    origin_x, origin_y = [float(value) for value in root.get('viewBox').split()[:2]]
    result = {}
    group = next(element for element in root if element.get('id') == 'markers')
    for marker in group:
        match = re.match(r'translate\(([-\d.]+)[, ]+([-\d.]+)\)', marker.get('transform', ''))
        if not match:
            raise ValueError(f'{floor}: marker {marker.get("id")} has no position')
        point = (float(match.group(1)) - origin_x, float(match.group(2)) - origin_y)
        result[marker.get('id')] = {'point': point, 'kind': marker.get('data-icon')}
    return result


class Floor:
    def __init__(self, entry):
        self.floor = f'{entry["floor"]}F'
        self.view_box = entry['viewBox']
        spatial = SPATIAL['floors'][self.floor]
        if [float(v) for v in self.view_box] != spatial['viewBox']:
            raise ValueError(f'{self.floor}: candidate viewBox differs from the plan')
        self.walkable = [a for a in spatial['areas'] if a['type'] == 'WALKABLE_AREA']
        self.blocked = [a for a in spatial['areas'] if a['type'] != 'WALKABLE_AREA']
        self.rooms = [a for a in spatial['areas'] if a['type'] in ('FACILITY', 'VERTICAL_CONNECTOR')]
        self.nodes = {n['id']: dict(n) for n in entry['nodes']}
        self.edges = [dict(e) for e in entry['edges']]
        self.source_counts = {'nodes': len(self.nodes), 'edges': len(self.edges)}
        self.user_edits = []
        self.edited_in_editor = entry.get('savedAt')
        # Approved coordinate corrections: same node ids and edges, only the listed points move.
        for correction in EDITS.get('nodeMoves', []):
            if correction['floor'] != self.floor:
                continue
            for move in correction['moves']:
                node = self.nodes[move['node']]
                if [node['x'], node['y']] != move['from']:
                    raise ValueError(f'{move["node"]} is not at its recorded position {move["from"]}')
                node['x'], node['y'] = move['to']
                for edge in self.edges:
                    if edge['from'] == move['node']:
                        edge['geometry'] = [list(move['to'])] + edge['geometry'][1:]
                    if edge['to'] == move['node']:
                        edge['geometry'] = edge['geometry'][:-1] + [list(move['to'])]
            self.user_edits.append(correction['request'])
        for edit in EDITS['edits']:
            if edit['floor'] != self.floor or self.edited_in_editor:
                continue
            for node in edit['addNodes']:
                self.nodes[node['id']] = {**node, 'floor': int(self.floor[0]), 'verification': 'ESTIMATED'}
            for edge in edit['addEdges']:
                self.edges.append({**edge, 'type': 'USER_EDIT', 'userRequest': edit['request']})
            self.user_edits.append(edit['request'])
        self.markers = markers(self.floor)
        self.added_nodes, self.added_edges, self.issues = [], [], []
        # Draft edges the user deleted: no created access may run along them again.
        draft = json.loads((PLANS / self.floor / 'graph.json').read_text(encoding='utf-8'))
        kept = {e['id'] for e in entry['edges']}
        self.deleted = [e for e in draft['edges'] if e['id'] not in kept
                        and not any(k.startswith(e['id'] + '__') for k in kept)]

    def point(self, node_id):
        node = self.nodes[node_id]
        return (node['x'], node['y'])

    def degree(self):
        result = {name: 0 for name in self.nodes}
        for edge in self.edges:
            result[edge['from']] += 1
            result[edge['to']] += 1
        return result

    def touching_group(self, point):
        """Group id of the smallest room an endpoint sits in or touches."""
        rooms = [room for room in self.rooms if point_in_polygon(point, room['polygon'])
                 or boundary_distance(point, room['polygon']) <= TOUCH]
        if not rooms:
            return None
        return group_id(min(rooms, key=lambda room: abs(area(room['polygon'])))['id'])

    def group_members(self, group):
        return [room for room in self.rooms if group_id(room['id']) == group]

    def facing_group(self, point):
        """Room straight ahead of a dead-end (axis-aligned gap ≤ NEAR, nothing in between)."""
        best = None
        for room in self.rooms:
            xs = [p[0] for p in room['polygon']]
            ys = [p[1] for p in room['polygon']]
            for fixed, face in ((0, None), (1, None)):
                free = 1 - fixed
                lo, hi = (min(xs), max(xs)) if free == 0 else (min(ys), max(ys))
                if not lo <= point[free] <= hi:
                    continue
                near_lo, near_hi = (min(xs), max(xs)) if fixed == 0 else (min(ys), max(ys))
                face = near_lo if point[fixed] < near_lo else near_hi if point[fixed] > near_hi else None
                if face is None:
                    continue
                gap = abs(point[fixed] - face)
                end = list(point)
                end[fixed] = face
                if gap <= NEAR and (best is None or gap < best[0]):
                    status, _, _ = check_segment(point, end, self.walkable, self.blocked, [room['id']])
                    if status == 'PASS':
                        best = (gap, group_id(room['id']))
        return best

    def classify(self):
        """ACCESS = an edge whose dead-end endpoint sits in/on (or right in front of) a facility."""
        degree = self.degree()
        self.entrances = {}
        self.entrance_gap = {}
        for edge in self.edges:
            target = None
            for end in (edge['to'], edge['from']):
                if degree[end] == 1:
                    target = self.touching_group(self.point(end))
                    if not target:
                        facing = self.facing_group(self.point(end))
                        if facing:
                            self.entrance_gap[end] = round(facing[0] * 0.1049, 2)
                            target = facing[1]
                    if target:
                        self.entrances.setdefault(target, []).append(end)
                        break
            edge['kind'] = 'ACCESS' if target or edge['type'] == 'ACCESS_CANDIDATE' else 'SKELETON'
            edge['target'] = target

    def validate(self, edge):
        ignore = [room['id'] for room in self.group_members(edge['target'])] if edge['target'] else []
        points = edge['geometry']
        results = [check_segment(a, b, self.walkable, self.blocked, ignore)
                   for a, b in zip(points, points[1:])]
        offending = sorted({o for r in results for o in r[2]})
        clearance = min(r[1] for r in results)
        return offending, clearance

    def on_edge(self, point):
        for edge in self.edges:
            for a, b in zip(edge['geometry'], edge['geometry'][1:]):
                if point_segment_distance(point, a, b) <= ON_EDGE:
                    return edge, a, b
        return None

    def split(self, edge, point, node_id):
        """Insert a node on an existing edge without moving any coordinate."""
        points = edge['geometry']
        for index, (a, b) in enumerate(zip(points, points[1:])):
            if point_segment_distance(point, a, b) < 0.01:
                first = points[:index + 1] + [list(point)]
                second = [list(point)] + points[index + 1:]
                break
        else:
            raise ValueError(f'{edge["id"]} does not contain {point}')
        self.nodes[node_id] = {'id': node_id, 'floor': int(self.floor[0]), 'x': point[0],
                               'y': point[1], 'verification': 'ESTIMATED'}
        self.added_nodes.append(node_id)
        self.edges.remove(edge)
        for suffix, part, start, end in (('L1', first, edge['from'], node_id),
                                         ('L2', second, node_id, edge['to'])):
            self.edges.append({**edge, 'id': f'{edge["id"]}__{suffix}', 'from': start, 'to': end,
                               'geometry': part, 'splitFrom': edge.get('splitFrom', edge['id'])})
            self.added_edges.append(f'{edge["id"]}__{suffix}')

    def perpendicular_access(self, group, face=None):
        """Shortest axis-aligned, collision-free path from a connector footprint to a walking edge."""
        members = self.group_members(group)
        xs = [p[0] for m in members for p in m['polygon']]
        ys = [p[1] for m in members for p in m['polygon']]
        x1, y1, x2, y2 = min(xs), min(ys), max(xs), max(ys)
        best = None
        wanted_face = face
        ignore = [m['id'] for m in members]
        for node_id, node in self.nodes.items():
            point = (node['x'], node['y'])
            for fixed in (0, 1):
                free = 1 - fixed
                if not ((x1, y1)[free] + 3 <= point[free] <= (x2, y2)[free] - 3):
                    continue
                face = (x1, y1)[fixed] if point[fixed] < (x1, y1)[fixed] else \
                    (x2, y2)[fixed] if point[fixed] > (x2, y2)[fixed] else None
                if face is None:
                    continue
                start = list(point)
                start[fixed] = face
                if wanted_face and side_of(fixed, face, x1, y1) != wanted_face:
                    continue
                distance = abs(point[fixed] - face)
                if distance > LINK_ACCESS_MAX or (best and distance >= best[0]):
                    continue
                if self.clear_access(start, point, ignore, None):
                    best = (distance, node_id, tuple(start), point)
        for edge in self.edges:
            if edge['kind'] != 'SKELETON':
                continue
            for a, b in zip(edge['geometry'], edge['geometry'][1:]):
                horizontal = abs(a[1] - b[1]) < 1e-6
                fixed, free = (1, 0) if horizontal else (0, 1)
                low = max(min(a[free], b[free]), (x1, y1)[free] + 3)
                high = min(max(a[free], b[free]), (x2, y2)[free] - 3)
                if low > high:
                    continue
                centre = ((x1 + x2) / 2, (y1 + y2) / 2)[free]
                position = min(max(centre, low), high)
                attach = [0, 0]
                attach[free], attach[fixed] = position, a[fixed]
                face = (y1, y2) if horizontal else (x1, x2)
                start = [0, 0]
                start[free] = position
                start[fixed] = face[0] if a[fixed] < face[0] else face[1] if a[fixed] > face[1] else None
                if start[fixed] is None:
                    continue
                if wanted_face and side_of(fixed, start[fixed], x1, y1) != wanted_face:
                    continue
                distance = abs(start[fixed] - attach[fixed])
                if distance > LINK_ACCESS_MAX or (best and distance >= best[0]):
                    continue
                if self.clear_access(start, attach, ignore, edge):
                    best = (distance, edge, tuple(start), tuple(attach))
        return best

    def clear_access(self, start, attach, ignore, edge):
        status, _, _ = check_segment(start, attach, self.walkable, self.blocked, ignore)
        if status != 'PASS' or crosses_any(self.edges, start, attach, edge):
            return False
        if any(collinear_overlap(start, attach, c, d) > 1 for deleted in self.deleted
               for c, d in zip(deleted['geometry'], deleted['geometry'][1:])):
            return False
        distance = math.dist(start, attach)
        if distance > 2 * CLEARANCE:
            ux, uy = (attach[0] - start[0]) / distance, (attach[1] - start[1]) / distance
            inner_a = (start[0] + ux * CLEARANCE, start[1] + uy * CLEARANCE)
            inner_b = (attach[0] - ux * CLEARANCE, attach[1] - uy * CLEARANCE)
            _, inner, _ = check_segment(inner_a, inner_b, self.walkable, self.blocked, ignore)
            if inner < CLEARANCE:
                return False
        return True


def side_of(fixed, value, x1, y1):
    if fixed == 0:
        return 'west' if abs(value - x1) < 1e-6 else 'east'
    return 'north' if abs(value - y1) < 1e-6 else 'south'


def collinear_overlap(a, b, c, d):
    for fixed in (0, 1):
        free = 1 - fixed
        if all(abs(p[fixed] - a[fixed]) < 1 for p in (b, c, d)):
            low = max(min(a[free], b[free]), min(c[free], d[free]))
            high = min(max(a[free], b[free]), max(c[free], d[free]))
            return max(0, high - low)
    return 0


def crosses_any(edges, a, b, skip):
    def orient(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    for edge in edges:
        if edge is skip:
            continue
        for c, d in zip(edge['geometry'], edge['geometry'][1:]):
            if orient(a, b, c) * orient(a, b, d) < -1e-6 and orient(c, d, a) * orient(c, d, b) < -1e-6:
                return True
    return False


def area(polygon):
    return sum(polygon[i][0] * polygon[(i + 1) % len(polygon)][1]
               - polygon[(i + 1) % len(polygon)][0] * polygon[i][1] for i in range(len(polygon))) / 2


def marker_group(floor, marker_id):
    point = floor.markers[marker_id]['point']
    if marker_id in MARKER_ROOM:
        return group_id(MARKER_ROOM[marker_id])
    rooms = [room for room in floor.rooms if point_in_polygon(point, room['polygon'])]
    return group_id(min(rooms, key=lambda room: abs(area(room['polygon'])))['id']) if rooms else None


def facility_entrance(floor, marker_id):
    """Existing entrance node(s) for a marker, or the reason none is confirmed."""
    approach = EDITS.get('exitApproaches', {}).get(marker_id)
    if approach:
        if approach not in floor.nodes:
            raise ValueError(f'{marker_id}: exit approach node {approach} is missing')
        return [approach], None
    if marker_id in INACTIVE:
        return [], '운행하지 않는 승강장(사용자 그래프에 없음)'
    if marker_id in LABELLED_STUBS:
        edge = next(e for e in floor.edges if e['id'] == LABELLED_STUBS[marker_id])
        degree = floor.degree()
        end = edge['to'] if degree[edge['to']] == 1 else edge['from']
        return [end], None
    group = marker_group(floor, marker_id)
    if group:
        nodes = floor.entrances.get(group, [])
        return (nodes, None) if nodes else ([], f'{group}에 연결된 출입 노드 없음')
    point = floor.markers[marker_id]['point']
    degree = floor.degree()
    close = [n for n, d in degree.items() if d == 1
             and math.dist(floor.point(n), point) <= POINT_MATCH]
    if close:
        return close, None
    return [], '시설 도형·출입 노드 없음(표시 마커만 있음)'


def main():
    source = json.loads(SOURCE.read_text(encoding='utf-8'))
    entries = []
    for entry in source['floors']:
        override = FLOOR_EDITS / f'{entry["floor"]}F.json'
        if override.exists():
            saved = json.loads(override.read_text(encoding='utf-8'))
            entry = {**entry, 'nodes': saved['nodes'], 'edges': saved['edges'],
                     'savedAt': saved['savedAt']}
        entries.append(entry)
    floors = {f'{entry["floor"]}F': Floor(entry) for entry in entries}
    for floor in floors.values():
        floor.classify()

    offsets = {f: SPATIAL['floors'][f]['stationOffset'] for f in floors}
    links = []
    for legacy in LEGACY['verticalLinks']:
        link = json.loads(json.dumps(legacy))
        if link['id'] == 'VF-1F-2F-TMO-ESCALATOR':
            link['direction'] = 'both'
            link['routingEnabled'] = True
            link['connectionStatus'] = 'user_confirmed_1f_2f_connection'
            link['weightStatus'] = 'calculated_assumption'
        source_marker, target_marker = LINK_ENDPOINTS.get(
            link['id'], (link['from']['sourceMarkerId'], link['to']['targetMarkerId']))
        ends, reasons = {}, []
        for side, marker_id in (('from', source_marker), ('to', target_marker)):
            floor = floors[marker_id[:2]]
            marker = floor.markers[marker_id]
            group = marker_group(floor, marker_id)
            node, how = None, None
            if group and floor.entrances.get(group):
                node = floor.entrances[group][0]
                gap = floor.entrance_gap.get(node)
                how = 'NODE_AT_BOARDING_POINT' + (f'(앞 {gap}m)' if gap else '')
            elif group is None:
                reasons.append(f'{marker_id}: 시설 도형 밖(외부) 표시')
            elif marker_id in EDITS['noAccess']:
                # A user-confirmed dead end: never generate an access edge here.
                reasons.append(f'{marker_id}: {EDITS["noAccess"][marker_id]}')
            else:
                hit = floor.on_edge(marker['point'])
                if hit:
                    edge, a, b = hit
                    projected = nearest(marker['point'], a, b)
                    node = f'{floor.floor}_LINK_{marker_id}'
                    floor.split(edge, projected, node)
                    how = 'SPLIT_WALKING_EDGE'
                    floor.entrances.setdefault(group, []).append(node)
                else:
                    found = floor.perpendicular_access(
                        group, EDITS['accessFace'].get(marker_id, {}).get('face'))
                    if found:
                        distance, edge, start, attach = found
                        joint = f'{floor.floor}_LINK_J_{marker_id}'
                        if isinstance(edge, str):
                            joint = edge
                        elif math.dist(attach, edge['geometry'][0]) < 0.01:
                            joint = edge['from']
                        elif math.dist(attach, edge['geometry'][-1]) < 0.01:
                            joint = edge['to']
                        else:
                            floor.split(edge, attach, joint)
                        node = f'{floor.floor}_LINK_{marker_id}'
                        floor.nodes[node] = {'id': node, 'floor': int(floor.floor[0]), 'x': start[0],
                                             'y': start[1], 'verification': 'ESTIMATED'}
                        floor.added_nodes.append(node)
                        floor.edges.append({'id': f'{floor.floor}_LINK_E_{marker_id}', 'from': joint,
                                            'to': node, 'type': 'LINK_ACCESS',
                                            'geometry': [list(attach), list(start)],
                                            'kind': 'ACCESS', 'target': group})
                        floor.added_edges.append(f'{floor.floor}_LINK_E_{marker_id}')
                        floor.entrances.setdefault(group, []).append(node)
                        how = f'ACCESS_EDGE_CREATED({distance * 0.1049:.1f}m)'
                        if distance > LONG_ACCESS:
                            how += ' LONG'
                    else:
                        reasons.append(f'{marker_id}: 보행 영역 안에서 충돌 없는 접근 동선 미확인')
            ends[side] = {'marker': marker_id, 'node': node, 'how': how, 'point': list(marker['point'])}
        a, b = ends['from']['point'], ends['to']['point']
        fa, fb = source_marker[:2], target_marker[:2]
        aligned = math.dist((a[0] + offsets[fa][0], a[1] + offsets[fa][1]),
                            (b[0] + offsets[fb][0], b[1] + offsets[fb][1]))
        if aligned > 1:
            reasons.append(f'층 격자 정렬 {aligned:.1f} 단위 불일치')
        if not link['routingEnabled']:
            reasons.append(f'기존 데이터에서 비활성(direction={legacy["direction"]})')
        up = int(fb[0]) > int(fa[0])
        times = link['transferTimeSeconds']
        link['from'] = {'sourceFloor': fa, 'sourceMarkerId': source_marker,
                        'sourceGraphNodeId': ends['from']['node'], 'sourcePointSvg': a,
                        'sourceApproachDistanceM': 0, 'connection': ends['from']['how']}
        link['to'] = {'targetFloor': fb, 'targetMarkerId': target_marker,
                      'targetGraphNodeId': ends['to']['node'], 'targetPointSvg': b,
                      'targetApproachDistanceM': 0, 'connection': ends['to']['how']}
        link['distanceMIncludingApproach'] = link['facilityDistanceM']
        link['dijkstraWeightSeconds'] = {'sourceToTarget': times['up'] if up else times['down'],
                                         'targetToSource': times['down'] if up else times['up']}
        link['planAlignmentUnits'] = round(aligned, 2)
        link['legacyRoutingEnabled'] = legacy['routingEnabled']
        link['routingEnabled'] = not reasons
        link['verificationStatus'] = 'ESTIMATED' if not reasons else 'UNVERIFIED'
        if reasons:
            link['disabledReasons'] = reasons
        links.append(link)

    issues, floors_out = [], {}
    for name, floor in floors.items():
        degree = floor.degree()
        edges = []
        for edge in floor.edges:
            offending, clearance = floor.validate(edge)
            points = edge['geometry']
            meters = round(length(points) * SPATIAL['floors'][name]['metersPerUnit'], 4)
            diagonal = any(abs(a[0] - b[0]) > 1e-6 and abs(a[1] - b[1]) > 1e-6
                           for a, b in zip(points, points[1:]))
            if offending:
                issues.append({'floor': name, 'severity': 'ERROR', 'code': 'COLLISION',
                               'reference': edge['id'], 'detail': ', '.join(offending)})
            elif clearance < CLEARANCE and edge['kind'] == 'SKELETON':
                issues.append({'floor': name, 'severity': 'WARNING', 'code': 'LOW_CLEARANCE',
                               'reference': edge['id'], 'detail': f'{clearance * 0.1049:.2f}m'})
            if diagonal:
                issues.append({'floor': name, 'severity': 'ERROR', 'code': 'DIAGONAL',
                               'reference': edge['id'], 'detail': ''})
            edges.append({
                'id': edge['id'], 'source': edge['from'], 'target': edge['to'],
                'type': edge['kind'], 'sourceType': edge['type'], 'label': edge.get('label'),
                'accessTarget': edge['target'], 'geometrySvg': points,
                'routingEnabled': not offending, 'distanceM': meters,
                'timeSeconds': round(meters / WALKING_SPEED, 3),
                'dijkstraWeightSeconds': round(meters / WALKING_SPEED, 3),
                'clearanceM': round(clearance * 0.1049, 3) if math.isfinite(clearance) else None,
                'verificationStatus': 'UNVERIFIED' if offending else 'ESTIMATED',
                'collision': offending or None,
                # Same-floor step/slope data is not surveyed yet; user-edits may mark edges.
                'accessibility': EDITS.get('edgeAccessibility', {}).get(edge['id'], 'UNKNOWN'),
                **({'splitFrom': edge['splitFrom']} if edge.get('splitFrom') else {}),
            })
        nodes = [{'id': n['id'], 'x': n['x'], 'y': n['y'],
                  'kind': n.get('type') or ('endpoint' if degree[n['id']] == 1 else
                                            'junction' if degree[n['id']] > 2 else 'corridor'),
                  'label': n.get('label'), 'facilityNames': n.get('facilityNames'),
                  'verificationStatus': 'ESTIMATED'} for n in floor.nodes.values()]
        floors_out[name] = {'svg': f'station-skeleton/{name}/original.svg', 'nodes': nodes,
                            'edges': edges, 'sourceCounts': floor.source_counts,
                            'addedNodes': floor.added_nodes, 'addedEdges': floor.added_edges,
                            'userEdits': floor.user_edits,
                            'editorSavedAt': floor.edited_in_editor,
                            'entrances': floor.entrances}

    floor3 = floors['3F']
    current_3f_markers = web_markers('3F')
    facilities, places, unmapped = [], [], []
    for place in LEGACY_STATION['places']:
        marker_id = PLACE_MARKERS.get(place['id'])
        marker = floor3.markers.get(marker_id) if marker_id else None
        current_marker = current_3f_markers.get(marker_id, {})
        current_name = current_marker.get('name') or place['name']
        nodes, reason = facility_entrance(floor3, marker_id) if marker else ([], '개정 평면도에 표시 없음')
        if marker and nodes:
            nodes = sorted(nodes, key=lambda n: math.dist(floor3.point(n), marker['point']))
        if not nodes:
            unmapped.append({'placeId': place['id'], 'name': place['name'], 'marker': marker_id,
                             'reason': reason})
        position = [round(marker['point'][0], 1), round(marker['point'][1], 1)] if marker else None
        shared = [n for n in nodes if floor3.nodes[n].get('type') == 'SHARED_ENTRANCE']
        facilities.append({
            'id': place['id'], 'name': current_name, 'floor': '3F',
            'markerId': marker_id if marker else None, 'displayPosition': position,
            'entrances': [{
                'id': f'3F:{place["id"]}:entrance' + (f'-{i + 1}' if i else ''),
                'position': list(floor3.point(n)), 'connectedNodeId': n, 'accessible': None,
                'verificationStatus': 'ESTIMATED',
                'kind': 'SHARED_ENTRANCE' if n in shared else 'APPROACH_POINT_NOT_VERIFIED_ENTRANCE',
            } for i, n in enumerate(nodes)],
        })
        aliases = [alias for alias in place['aliases']
                   if not (place['id'] == 47 and alias == '1번 출구')]
        if current_name != place['name']:
            aliases.append(place['name'])
        if place.get('sourceName') and place['sourceName'] != current_name:
            aliases.append(place['sourceName'])
        places.append({**place, 'name': current_name, 'sourceName': current_name,
                       'aliases': aliases, 'floor': '3F', 'x': position[0] if position else None,
                       'y': position[1] if position else None, 'onMap': marker is not None,
                       'routeNodeId': nodes[0] if nodes else None,
                       'isApproximate': marker_id in EDITS.get('exitApproaches', {})})

    # Other floors: every named marker on the revised plan becomes a searchable destination.
    for floor_name, base_id in OTHER_FLOOR_PLACE_BASE.items():
        floor = floors[floor_name]
        web = web_markers(floor_name)
        labels = plan_labels(floor_name)
        for index, marker_id in enumerate(sorted(floor.markers)):
            marker = floor.markers[marker_id]
            label = nearest_label(labels, marker['point'])
            web_name = web.get(marker_id, {}).get('name')
            name = place_name(marker['kind'], web_name, label)
            if not name or marker_id in INACTIVE:
                continue
            nodes, reason = facility_entrance(floor, marker_id)
            nodes = sorted(nodes, key=lambda n: math.dist(floor.point(n), marker['point']))
            place_id = base_id + index
            if not nodes:
                unmapped.append({'placeId': place_id, 'name': name, 'marker': marker_id,
                                 'floor': floor_name, 'reason': reason})
            position = [round(marker['point'][0], 1), round(marker['point'][1], 1)]
            category = place_category(web.get(marker_id, {}).get('role'), name, marker['kind'])
            facilities.append({
                'id': place_id, 'name': name, 'floor': floor_name, 'markerId': marker_id,
                'displayPosition': position,
                'entrances': [{
                    'id': f'{floor_name}:{place_id}:entrance' + (f'-{i + 1}' if i else ''),
                    'position': list(floor.point(n)), 'connectedNodeId': n, 'accessible': None,
                    'verificationStatus': 'ESTIMATED', 'kind': 'APPROACH_POINT_NOT_VERIFIED_ENTRANCE',
                } for i, n in enumerate(nodes)],
            })
            previous_name = web.get(marker_id, {}).get('previousName')
            aliases = [f'{floor_name[0]}층'] + (['지하철', '도시철도']
                                               if marker_id == '1F-P12' else [])
            if previous_name and previous_name != name and previous_name not in ('계단', '에스컬레이터'):
                aliases.append(previous_name)
            places.append({
                'id': place_id, 'name': name, 'sourceName': web.get(marker_id, {}).get('name') or name,
                'category': category,
                'aliases': aliases,
                'nameStatus': 'labeled',
                'floor': floor_name, 'onMap': True, 'x': position[0], 'y': position[1],
                'routeNodeId': nodes[0] if nodes else None,
                'isApproximate': marker_id in EDITS.get('exitApproaches', {}),
            })

    # QR starts: nearest existing 3F node to the legacy start (no node is added).
    legacy_nodes = {n['id']: n for n in LEGACY['floors']['3F']['nodes']}
    starts = {}
    for start_id, legacy_id in START_NODES.items():
        legacy_node = legacy_nodes[legacy_id]
        point = (legacy_node['x'] + WEB_TO_PLAN_3F[0], legacy_node['y'] + WEB_TO_PLAN_3F[1])
        degree = floor3.degree()
        node = min((n for n in floor3.nodes if degree[n] > 1),
                   key=lambda n: math.dist(floor3.point(n), point))
        starts[start_id] = {'legacyNodeId': legacy_id, 'planPoint': [round(v, 1) for v in point],
                            'node': node, 'distanceM': round(math.dist(floor3.point(node), point) * 0.1049, 1)}

    graph = {
        'schemaVersion': 3, 'graphKind': 'USER_SKELETON',
        'sourceSha256': sha256(SOURCE), 'source': str(SOURCE.relative_to(ROOT)),
        'status': source['status'],
        'method': {**LEGACY['method'],
                   'sameFloorDistance': 'user skeleton geometry length × 0.1049 m/SVG unit (shared 190-unit grid estimate)',
                   'verticalApproach': 'connector access is part of the floor graph; link weights exclude approach'},
        'floors': floors_out, 'verticalLinks': links, 'startPoints': starts,
        'unmappedFacilities': unmapped, 'issues': issues,
    }
    (DATA / 'navigation/graph.generated.json').write_text(
        json.dumps(graph, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    (DATA / 'navigation/facilities.generated.json').write_text(
        json.dumps({'schemaVersion': 3, 'facilities': facilities}, ensure_ascii=False,
                   separators=(',', ':')) + '\n', encoding='utf-8')
    station = {
        'generatedFrom': {
            'graph': f'{SOURCE.relative_to(ROOT)} (사용자 수정 Skeleton) → scripts/import-skeleton-candidate.py',
            'map': 'public/station-skeleton/3F/original.svg (개정 평면도)',
            'note': '사용자 수정 중심선입니다. 실제 문·개찰구 위치와 거리는 현장 확인이 필요합니다.',
        },
        'floor': 3, 'viewBox': SPATIAL['floors']['3F']['viewBox'],
        'metersPerUnit': SPATIAL['floors']['3F']['metersPerUnit'],
        'nodes': [{'id': n['id'], 'name': n.get('label') or '',
                   'type': 'approach' if n['kind'] in ('endpoint', 'SHARED_ENTRANCE') else 'corridor',
                   'x': n['x'], 'y': n['y']} for n in floors_out['3F']['nodes']],
        'edges': [{'id': e['id'], 'source': e['source'], 'target': e['target'],
                   'length': round(length(e['geometrySvg']), 1)} for e in floors_out['3F']['edges']],
        'places': places,
    }
    (DATA / 'station/station3f.generated.json').write_text(
        json.dumps(station, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({
        'counts': {f: {'source': v['sourceCounts'], 'nodes': len(v['nodes']), 'edges': len(v['edges']),
                       'access': sum(e['type'] == 'ACCESS' for e in v['edges']),
                       'disabled': [e['id'] for e in v['edges'] if not e['routingEnabled']],
                       'added': v['addedNodes']} for f, v in floors_out.items()},
        'issues': issues, 'starts': starts, 'unmapped': unmapped,
        'links': [(l['id'], l['routingEnabled'], l['from']['connection'], l['to']['connection'],
                   l.get('disabledReasons')) for l in links],
    }, ensure_ascii=False, indent=1))


def nearest(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return (round(a[0] + t * dx, 3), round(a[1] + t * dy, 3))


if __name__ == '__main__':
    main()

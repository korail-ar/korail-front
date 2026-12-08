"""Extract spatial polygons from the revised floor plans (station-skeleton/<floor>/original.svg).

Shapes are classified by their Illustrator layer id, not by colour: BLD*_바닥 is the walkable
building floor, S* rooms are facilities, V*/T* are vertical connectors, WALL* are hatched walls
and TRK/OUT/PRK/ROOF/RD are outside the station building. Text and icons are ignored. The
0.1049 m/unit scale is the shared 190-unit grid estimate, not a survey.
Run from ui/: python scripts/build-spatial-data.py
"""

import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLANS = ROOT / 'public/station-skeleton'
DESTINATION = ROOT / 'src/data/navigation/spatial.generated.json'
FLOORS = ('1F', '2F', '3F', '4F')
METERS_PER_UNIT = 0.1049
# Adding these offsets to a floor's native coordinates aligns its grid labels with 3F.
FLOOR_OFFSETS = {'1F': [205.7, 45.8], '2F': [480.9, 1412.5], '3F': [0, 0], '4F': [258.5, 183.4]}
TYPES = (
    (r'BLD.*_바닥$', 'WALKABLE_AREA'),
    (r'S\d+\w*$', 'FACILITY'),
    (r'[VT]\d+\w*$', 'VERTICAL_CONNECTOR'),
    (r'WALL\d+$', 'WALL'),
    (r'(TRK|OUT\d*|PRK|ROOF|RD\d+)$', 'UNKNOWN_AREA'),
)
CURVE_STEPS = 8


def layer_id(raw):
    """Illustrator escapes a leading digit (_x31_F-S01) and underscores (_x5F_)."""
    return re.sub(r'_x([0-9A-F]{2})_', lambda match: chr(int(match.group(1), 16)), raw)


def path_polygon(d):
    tokens = re.findall(r'[MmLlHhVvZzCcSsQq]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?', d)
    points, index, command = [], 0, None
    x = y = 0.0

    def take(count):
        nonlocal index
        values = [float(token) for token in tokens[index:index + count]]
        index += count
        return values

    while index < len(tokens):
        if re.match(r'[A-Za-z]', tokens[index]):
            command = tokens[index]
            index += 1
        relative = command.islower()
        kind = command.upper()
        if kind == 'Z':
            continue
        if kind in 'ML':
            dx, dy = take(2)
            x, y = (x + dx, y + dy) if relative else (dx, dy)
            points.append((x, y))
            if kind == 'M':
                command = 'l' if relative else 'L'
        elif kind == 'H':
            (value,) = take(1)
            x = x + value if relative else value
            points.append((x, y))
        elif kind == 'V':
            (value,) = take(1)
            y = y + value if relative else value
            points.append((x, y))
        elif kind in 'CSQ':
            values = take({'C': 6, 'S': 4, 'Q': 4}[kind])
            controls = [(values[i] + (x if relative else 0), values[i + 1] + (y if relative else 0))
                        for i in range(0, len(values), 2)]
            start = (x, y)
            if kind == 'S':
                controls = [start] + controls
            for step in range(1, CURVE_STEPS + 1):
                t = step / CURVE_STEPS
                curve = [start] + controls
                while len(curve) > 1:
                    curve = [((1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1])
                             for a, b in zip(curve, curve[1:])]
                points.append(curve[0])
            x, y = controls[-1]
        else:
            raise ValueError(f'Unsupported SVG path command {command}')
    deduplicated = [point for i, point in enumerate(points)
                    if i == 0 or abs(point[0] - points[i - 1][0]) + abs(point[1] - points[i - 1][1]) > 1e-6]
    if len(deduplicated) > 1 and deduplicated[0] == deduplicated[-1]:
        deduplicated.pop()
    return [[round(px, 3), round(py, 3)] for px, py in deduplicated]


def rectangle(element):
    x, y, width, height = [float(element.get(key, 0)) for key in ('x', 'y', 'width', 'height')]
    if width <= 0 or height <= 0:
        raise ValueError(f'Invalid rectangle: {element.get("id")}')
    return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]


def floor_areas(floor_id):
    source = f'station-skeleton/{floor_id}/original.svg'
    root = ET.parse(PLANS / floor_id / 'original.svg').getroot()
    origin_x, origin_y = [float(value) for value in root.get('viewBox').split()[:2]]
    groups = [group for group in root.iter() if group.get('id') in ('zones', 'floor', 'rooms')]
    elements = (element for group in groups for element in group) if groups else next(
        group for group in root.iter() if group.get('id') == '_공간')
    areas, doors = [], []
    for element in elements:
        tag = element.tag.rsplit('}', 1)[-1]
        identifier = layer_id(element.get('id', ''))
        suffix = identifier.split('-', 1)[-1]
        if tag == 'line' and re.match(r'D\d+$', suffix):
            doors.append({'id': identifier, 'floor': floor_id, 'points': [
                [float(element.get('x1')) - origin_x, float(element.get('y1')) - origin_y],
                [float(element.get('x2')) - origin_x, float(element.get('y2')) - origin_y]]})
            continue
        area_type = next((value for pattern, value in TYPES if re.match(pattern, suffix)), None)
        if area_type is None:
            continue
        # ponytail: 1F-OUT2 is the drawn outdoor approach to exit 5; field verification may
        # narrow this walkable area, so replace this exception with surveyed walkway geometry.
        if identifier == '1F-OUT2':
            area_type = 'WALKABLE_AREA'
        polygon = rectangle(element) if tag == 'rect' else path_polygon(element.get('d'))
        polygon = [[round(x - origin_x, 3), round(y - origin_y, 3)] for x, y in polygon]
        areas.append({
            'id': identifier, 'floor': floor_id, 'type': area_type, 'polygon': polygon,
            'verificationStatus': 'ESTIMATED', 'source': source,
        })
    return root, areas, doors


def main():
    floors = {}
    for floor_id in FLOORS:
        root, areas, doors = floor_areas(floor_id)
        floors[floor_id] = {
            'floor': floor_id, 'coordinateSystem': 'SVG_VIEWBOX',
            'metersPerUnit': METERS_PER_UNIT, 'scaleVerificationStatus': 'ESTIMATED',
            'viewBox': [0, 0, *[float(value) for value in root.get('viewBox').split()[2:]]],
            'stationOffset': FLOOR_OFFSETS[floor_id],
            'areas': areas, 'doors': doors,
        }
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    DESTINATION.write_text(json.dumps({'schemaVersion': 2, 'floors': floors}, ensure_ascii=False,
                                      separators=(',', ':')) + '\n', encoding='utf-8')
    print({floor: len(data['areas']) for floor, data in floors.items()})


if __name__ == '__main__':
    main()

"""Planar checks shared by the skeleton graph build (stdlib only)."""

import math


def point_in_polygon(point, polygon):
    x, y = point
    inside = False
    for index, (ax, ay) in enumerate(polygon):
        bx, by = polygon[(index + 1) % len(polygon)]
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def point_segment_distance(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0 if not length else max(0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length))
    return math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy)


def segments_intersect(a, b, c, d):
    def cross(o, p, q):
        return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    return (cross(a, b, c) * cross(a, b, d) < 0) and (cross(c, d, a) * cross(c, d, b) < 0)


def segment_distance(a, b, c, d):
    if segments_intersect(a, b, c, d):
        return 0.0
    return min(point_segment_distance(a, c, d), point_segment_distance(b, c, d),
               point_segment_distance(c, a, b), point_segment_distance(d, a, b))


def boundary_distance(point, polygon):
    return min(point_segment_distance(point, polygon[i], polygon[(i + 1) % len(polygon)])
               for i in range(len(polygon)))


def polygon_edges(polygon):
    return [(polygon[i], polygon[(i + 1) % len(polygon)]) for i in range(len(polygon))]


def samples(a, b, step=0.5):
    count = max(1, math.ceil(math.dist(a, b) / step))
    return [(a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count)
            for i in range(count + 1)]


def check_segment(a, b, walkable, blocked, ignore=(), tolerance=0.25):
    """Return (status, clearance_units, offending_area_ids).

    FAIL: a sample lies strictly inside a blocking area or outside every walkable area.
    Samples within `tolerance` of a boundary count as touching, not entering.
    `ignore` lists area ids the segment may touch at its end (the access target).
    """
    offending = set()
    for point in samples(a, b):
        inside_walkable = any(point_in_polygon(point, area['polygon'])
                              or boundary_distance(point, area['polygon']) <= tolerance
                              for area in walkable)
        if not inside_walkable:
            offending.add('OUTSIDE_WALKABLE')
        for area in blocked:
            if area['id'] in ignore:
                continue
            if point_in_polygon(point, area['polygon']) \
                    and boundary_distance(point, area['polygon']) > tolerance:
                offending.add(area['id'])
    clearance = math.inf
    for area in blocked:
        if area['id'] in ignore:
            continue
        for c, d in polygon_edges(area['polygon']):
            clearance = min(clearance, segment_distance(a, b, c, d))
    for area in walkable:
        for c, d in polygon_edges(area['polygon']):
            clearance = min(clearance, segment_distance(a, b, c, d))
    return ('FAIL' if offending else 'PASS'), clearance, sorted(offending)

import { describe, expect, it } from 'vitest';

import { DEFAULT_START, STATION, findStartPoint } from './data';
import matchOcrStart from './ocrStart';
import { findRoute } from './route';

describe('camera OCR departure', () => {
  it('requires a routable facility and keeps its floor as the departure floor', () => {
    const place = STATION.places.find((item) => item.routeNodeId && item.floor !== '3F'
      && item.name.length >= 3);
    expect(place).toBeDefined();
    const matched = matchOcrStart(place!.name, place!.floor);
    expect(matched.status).toBe('CANDIDATES');
    expect(matched.candidates.some((item) => item.place.id === place!.id && item.routeReady)).toBe(true);
    const start = findStartPoint(`facility:${place!.id}`);
    expect(start.floor).toBe(place!.floor);
    expect(start.nodeId).toBe(place!.routeNodeId);
    expect(findRoute(start.nodeId, start.nodeId, place!.floor, 'NORMAL', start.floor)).not.toBeNull();
    expect(findRoute(start.nodeId, DEFAULT_START.nodeId, '3F', 'NORMAL', start.floor)).not.toBeNull();
  });

  it('does not turn unrelated OCR text into a departure', () => {
    expect(matchOcrStart('없는 간판 12345').candidates).toEqual([]);
    expect(findStartPoint('facility:not-a-place').id).toBe('concourse');
  });

  it('keeps an OCR match visible when its place has no route node', () => {
    const place = STATION.places.find((item) => !item.routeNodeId && item.name.length >= 3);
    expect(place).toBeDefined();
    const matched = matchOcrStart(place!.name, place!.floor);
    expect(matched.candidates.some((item) => item.place.id === place!.id && !item.routeReady)).toBe(true);
  });

  it('matches a place alias from the canonical station data', () => {
    const place = STATION.places.find((item) => item.aliases.some((alias) => alias.length >= 3));
    expect(place).toBeDefined();
    const alias = place!.aliases.find((item) => item.length >= 3)!;
    expect(matchOcrStart(alias, place!.floor).candidates.some((item) => item.place.id === place!.id)).toBe(true);
  });
});

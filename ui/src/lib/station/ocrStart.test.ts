import { describe, expect, it } from 'vitest';

import { DEFAULT_START, STATION, findStartPoint } from './data';
import matchOcrStart from './ocrStart';
import ocrCache from '../../../public/landmarks/ocr-cache.json';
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

  it('matches verified English signs regardless of case and punctuation', () => {
    expect(matchOcrStart('art box', '1F').candidates.map((item) => item.place.id)).toContain(1014);
    expect(matchOcrStart('MARU-NOVA', '3F').candidates.map((item) => item.place.id)).toContain(26);
  });

  it('matches a slight OCR error while rejecting unrelated text', () => {
    expect(matchOcrStart('MARUN0VA', '3F').candidates.map((item) => item.place.id)).toContain(26);
    expect(matchOcrStart('COBRA DOGS', '3F').candidates.map((item) => item.place.id)).not.toContain(26);
  });

  it('does not use floor labels or generic signs alone as location clues', () => {
    ['1층', '4층', '화장실', 'Toilet', '부산어묵'].forEach((text) => {
      expect(matchOcrStart(text).candidates).toEqual([]);
    });
  });

  it('retains multiple candidates for duplicate facility names', () => {
    const groups = Map.groupBy(STATION.places, (place) => place.name);
    const duplicate = [...groups.values()].find((places) => places.length > 1 && places[0].name.length >= 3);
    if (duplicate) {
      const ids = matchOcrStart(duplicate[0].name).candidates.map((item) => item.place.id);
      expect(ids).toContain(duplicate[0].id);
      expect(ids).toContain(duplicate[1].id);
    }
  });

  it('processes all 42 cached OCR texts without losing the candidate contract', () => {
    expect(Object.keys(ocrCache)).toHaveLength(42);
    Object.values(ocrCache).forEach((result) => {
      expect(Array.isArray(matchOcrStart(result.text).candidates)).toBe(true);
    });
  }, 30000);
});

import { STATION } from './data';
import matcher from './ocrMatcher';
import type { StationPlace } from './types';

const facilities = {
  stationId: 'daejeon',
  sourceDate: '2026-12-03',
  facilities: STATION.places.map((place) => ({
    id: place.id,
    name: place.name,
    floor: place.floor,
    floorLabel: place.floor,
    aliases: [place.sourceName, ...place.aliases],
    routeNodeId: place.routeNodeId,
  })),
};

/** OCR text is a nearby sign clue; the user must choose a facility before setting a start. */
export default function matchOcrStart(text: string, floor?: string): StationPlace[] {
  const result = matcher.match(text, facilities, floor ? { floors: [floor] } : {});
  if (result.status !== 'CANDIDATES') return [];
  const ids = new Set<number>(result.candidates.map((candidate: { id: number }) => candidate.id));
  return STATION.places.filter((place) => ids.has(place.id) && Boolean(place.routeNodeId));
}

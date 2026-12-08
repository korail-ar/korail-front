import ocrAliases from '@/data/station/ocr-aliases.json';

import { STATION } from './data';
import matcher from './ocrMatcher';
import type { FloorId, StationPlace } from './types';

export interface OcrPlaceCandidate {
  place: StationPlace;
  matchedTerm: string;
  matchKind: 'name' | 'namePart' | 'alias';
  how: 'exact' | 'fuzzy';
  routeReady: boolean;
}

export interface OcrPlaceMatch {
  status: 'NO_TEXT' | 'NO_MATCH' | 'NO_MATCH_ON_FLOOR' | 'CANDIDATES';
  candidates: OcrPlaceCandidate[];
  hiddenByFloor: number;
}

/** Canonical place data and aliases also carry the route node used after confirmation. */
const placeCatalog = {
  stationId: 'daejeon',
  facilities: STATION.places.map((place) => ({
    id: String(place.id),
    name: place.name,
    floor: place.floor,
    floorLabel: place.floor,
    aliases: [...new Map([place.sourceName, ...place.aliases,
      ...((ocrAliases as Record<string, { verificationStatus: string; aliases: string[] }>)[String(place.id)]?.verificationStatus === 'VERIFIED_SIGN'
        ? (ocrAliases as Record<string, { aliases: string[] }>)[String(place.id)].aliases : [])]
      .filter((alias) => alias && !/^[1-4]\s*(?:층|f)$/i.test(alias.trim()))
      .map((alias) => [matcher.normalize(alias), alias])).values()],
    routeNodeId: place.routeNodeId,
  })),
};

const placesById = new Map(STATION.places.map((place) => [place.id, place]));

/** OCR text is a sign clue, never an automatically confirmed position. */
export default function matchOcrStart(text: string, floor?: FloorId): OcrPlaceMatch {
  if (new Set(['화장실', 'toilet', '부산어묵', '김밥']).has(matcher.normalize(text))) {
    return { status: 'NO_MATCH', candidates: [], hiddenByFloor: 0 };
  }
  const result = matcher.match(text, placeCatalog, floor ? { floors: [floor] } : {});
  const candidates = (result.candidates as {
    id: string; matchedTerm: string; matchKind: OcrPlaceCandidate['matchKind'];
    how: OcrPlaceCandidate['how'];
  }[]).flatMap((candidate) => {
    const place = placesById.get(Number(candidate.id));
    if (!place) return [];
    return [{ place, matchedTerm: candidate.matchedTerm, matchKind: candidate.matchKind,
      how: candidate.how, routeReady: Boolean(place.routeNodeId) }];
  });
  return { status: result.status as OcrPlaceMatch['status'], candidates,
    hiddenByFloor: result.hiddenByFloor };
}

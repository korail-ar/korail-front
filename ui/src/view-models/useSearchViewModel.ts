'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  QUICK_FILTERS,
  FLOOR_LABELS,
  STATION,
  isQuickFilterId,
  type QuickFilterId,
} from '@/lib/station/data';
import { findRoute } from '@/lib/station/route';
import { searchPlaces, searchPlatforms } from '@/lib/station/search';
import type { StationPlace } from '@/lib/station/types';
import useJourney from '@/lib/station/useJourney';

type SearchCategory = QuickFilterId | 'platform';

/** 검색 입력, 분류, 결과와 화면 이동을 한곳에서 관리한다. */
export default function useSearchViewModel() {
  const router = useRouter();
  const { params, start, href } = useJourney();
  const [query, setQuery] = useState(params.get('q') ?? '');
  const initialCategory = params.get('category');
  const category: SearchCategory | null =
    initialCategory === 'platform' || isQuickFilterId(initialCategory) ? initialCategory : null;

  const syncUrl = (nextQuery: string, nextCategory: SearchCategory | null) => {
    router.replace(href('/search', { q: nextQuery, category: nextCategory }), { scroll: false });
  };
  const changeQuery = (value: string) => {
    setQuery(value);
    syncUrl(value, null);
  };
  const toggleCategory = (id: SearchCategory) => {
    const next = category === id ? null : id;
    setQuery('');
    syncUrl('', next);
  };

  const filter = QUICK_FILTERS.find((item) => item.id === category);
  const platforms = filter ? [] : searchPlatforms(query);
  let results: StationPlace[] = [];
  if (filter) {
    results = STATION.places.filter(filter.matches);
  } else if (query.trim()) {
    results = searchPlaces(query);
  }
  const describe = (place: StationPlace) => {
    const route = place.routeNodeId
      ? findRoute(start.nodeId, place.routeNodeId, place.floor, 'NORMAL', start.floor)
      : null;
    return `${FLOOR_LABELS[place.floor]} · ${route ? `약 ${route.minutes}분` : '위치 확인 필요'}`;
  };

  return {
    startName: start.name,
    query,
    category,
    filter,
    results,
    platforms,
    hasSearched: Boolean(filter) || query.trim() !== '',
    changeQuery,
    toggleCategory,
    describe,
    selectPlace: (place: StationPlace) => router.push(href('/route', { to: place.id })),
    selectPlatform: (number: number, placeId: number) =>
      router.push(href('/route', { to: placeId, platform: number })),
    startHref: href('/start/manual', { q: query, category, next: '/search' }),
    homeHref: href('/'),
    platformHref: href('/platform'),
  };
}

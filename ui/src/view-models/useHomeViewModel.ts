'use client';

import { useState } from 'react';

import { navigationNode } from '@/lib/station/navigation';
import type { MapPoint } from '@/lib/station/types';
import useJourney from '@/lib/station/useJourney';

/** 홈의 일시적 지도 상태와 URL 기반 출발점을 화면에서 분리한다. */
export default function useHomeViewModel() {
  const { start, href } = useJourney();
  const [view, setView] = useState<'3d' | '2d'>('3d');
  const startPoint: MapPoint | null = navigationNode(`${start.floor ?? '3F'}:${start.nodeId}`)?.point ?? null;
  const startMarker = startPoint ? { point: startPoint, label: 'QR 출발점' } : undefined;

  return {
    view,
    toggleView: () => setView((value) => (value === '3d' ? '2d' : '3d')),
    startName: start.name,
    startMarker,
    startHref: href('/start'),
    searchHref: href('/search'),
    platformHref: href('/platform'),
    href,
  };
}

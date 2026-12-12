'use client';

import { useRouter } from 'next/navigation';

import { JOURNEY_KEYS } from '@/lib/station/data';
import getJourneyMapLayers from '@/lib/station/mapLayers';
import useJourney from '@/lib/station/useJourney';
import { requestWalkingPermission } from '@/lib/station/useWalking';

export default function useRouteViewModel() {
  const router = useRouter();
  const journey = useJourney();
  const { destination, route, href, platformNumber } = journey;

  return {
    journey,
    canGuide: journey.status === 'ok' && Boolean(destination && route),
    mapLayers: getJourneyMapLayers(journey),
    backHref: href(platformNumber ? '/platform' : '/search', {}, JOURNEY_KEYS),
    previewRoute: () => router.push(href('/route/preview', {}, JOURNEY_KEYS)),
    start3DGuide: () => router.push(href('/guide/3d', {}, JOURNEY_KEYS)),
    startGuide: async () => {
      await requestWalkingPermission();
      router.push(href('/guide', { step: 0 }, JOURNEY_KEYS));
    },
  };
}

'use client';

import { useRouter } from 'next/navigation';

import { PLATFORMS, findPlatform } from '@/lib/station/data';
import useJourney from '@/lib/station/useJourney';

export default function usePlatformViewModel() {
  const router = useRouter();
  const { params, start, href } = useJourney();
  const selected = findPlatform(params.get('platform'))?.number ?? null;
  const platform = PLATFORMS.find((item) => item.number === selected);

  return {
    selected,
    startName: start.name,
    startHref: href('/start/manual', { next: '/platform' }),
    categoryHref: (category: string) => href('/search', { category }),
    selectPlatform: (number: number) => {
      const choice = PLATFORMS.find((item) => item.number === number && item.isInService);
      if (choice) router.push(href('/route', { to: choice.placeId, platform: choice.number }));
    },
    platform,
    outOfService: PLATFORMS.filter((item) => !item.isInService).map((item) => item.number),
    backHref: href('/search'),
  };
}

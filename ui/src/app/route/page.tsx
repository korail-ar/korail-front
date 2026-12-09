import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import RouteScreen from './RouteScreen';

/** 목적지 선택 뒤 안내 방식을 고른다. */
export default function RoutePage() {
  return (
    <Suspense fallback={<ScreenFallback title="안내 방식 선택" />}>
      <RouteScreen />
    </Suspense>
  );
}

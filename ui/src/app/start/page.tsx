import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import ManualStartScreen from './manual/ManualStartScreen';

/** 출발 위치를 직접 검색하거나 주변 시설에서 고른다. */
export default function StartPage() {
  return (
    <Suspense fallback={<ScreenFallback title="출발지 직접 고르기" />}>
      <ManualStartScreen />
    </Suspense>
  );
}

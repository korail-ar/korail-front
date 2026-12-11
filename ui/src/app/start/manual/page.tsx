import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import ManualStartScreen from './ManualStartScreen';

export default function ManualStartPage() {
  return (
    <Suspense fallback={<ScreenFallback title="출발지 직접 고르기" />}>
      <ManualStartScreen />
    </Suspense>
  );
}

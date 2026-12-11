import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import RoutePreviewScreen from './RoutePreviewScreen';

export default function RoutePreviewPage() {
  return (
    <Suspense fallback={<ScreenFallback title="경로 확인" />}>
      <RoutePreviewScreen />
    </Suspense>
  );
}

import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import ThreeDGuideScreen from './ThreeDGuideScreen';

export default function ThreeDGuidePage() {
  return (
    <Suspense fallback={<ScreenFallback title="3D 길안내" />}>
      <ThreeDGuideScreen />
    </Suspense>
  );
}

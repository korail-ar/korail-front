import { Suspense } from 'react';

import ScreenFallback from '@/components/ScreenFallback/ScreenFallback';

import CameraScreen from './CameraScreen';

export default function CameraPage() {
  return <Suspense fallback={<ScreenFallback title="현위치 찾기" />}><CameraScreen /></Suspense>;
}

'use client';

import { useRouter, useSearchParams } from 'next/navigation';

import CameraStart from '@/app/start/CameraStart';
import useStartViewModel from '@/view-models/useStartViewModel';

import CameraPreview from './CameraPreview';

export default function CameraScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const preview = params.get('preview');
  const recovering = params.get('next')?.startsWith('/guide') ?? false;
  const vm = useStartViewModel();
  if (process.env.NODE_ENV === 'development' && (preview === 'success' || preview === 'failure')) {
    return <CameraPreview state={preview} />;
  }
  return <CameraStart variant="fullscreen" recovering={recovering} onSelect={vm.selectStart}
    onClose={() => router.push(vm.backHref)} />;
}

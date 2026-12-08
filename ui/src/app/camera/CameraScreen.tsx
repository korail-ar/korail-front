'use client';

import { useRouter } from 'next/navigation';

import CameraStart from '@/app/start/CameraStart';
import useStartViewModel from '@/view-models/useStartViewModel';

export default function CameraScreen() {
  const router = useRouter();
  const vm = useStartViewModel();
  return <CameraStart variant="fullscreen" onSelect={vm.selectStart}
    onClose={() => router.push(vm.backHref)} />;
}

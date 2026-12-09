'use client';

import { useRouter, useSearchParams } from 'next/navigation';

import CameraStart from '@/app/start/CameraStart';
import useStartViewModel from '@/view-models/useStartViewModel';

export default function CameraScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const vm = useStartViewModel();
  return (
    <CameraStart
      variant="fullscreen"
      recovering={params.get('next')?.startsWith('/guide') ?? false}
      onSelect={vm.selectStart}
      onClose={() => router.push(vm.backHref)}
    />
  );
}

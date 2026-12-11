import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import useRouteViewModel from './useRouteViewModel';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/station/useJourney', () => ({
  default: () => ({
    destination: { id: 32 },
    route: {},
    status: 'ok',
    platformNumber: undefined,
    href: (path: string) => path,
  }),
}));
vi.mock('@/lib/station/mapLayers', () => ({ default: () => ({}) }));
vi.mock('@/lib/station/useWalking', () => ({ requestWalkingPermission: vi.fn() }));

it('안내 방식 다음 단계에서 경로 확인 화면으로 이동한다', () => {
  const { result } = renderHook(() => useRouteViewModel());

  act(() => result.current.previewRoute());

  expect(push).toHaveBeenCalledWith('/route/preview');
});

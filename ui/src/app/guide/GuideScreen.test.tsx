import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import GuideScreen from './GuideScreen';

let platformNumber: number | undefined;
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/StationMap/StationMap', () => ({
  default: ({ overlay }: { overlay?: ReactNode }) => <div>{overlay}</div>,
}));
vi.mock('@/view-models/useGuideViewModel', () => ({ default: () => ({
  canGuide: true,
  journey: { destinationLabel: '매표소', platformNumber, stepIndex: 0, steps: [{}], mode: 'normal', start: { id: 'test-start' },
    href: (path: string) => path },
  step: { kind: 'arrive', floor: '3F', text: '도착', detail: '매표소에 도착했어요.', points: [] },
  mapLayers: {},
  backHref: '/route',
  lostHref: '/camera',
  next: { href: '/', label: '안내 끝내기' },
  searchHref: '/',
}) }));

describe('GuideScreen final step', () => {
  it('shows the arrival notice without narration or map actions', () => {
    platformNumber = undefined;
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [{ lang: 'ko-KR', name: 'Korean', localService: true }],
      speak, cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    } });

    render(<GuideScreen />);
    expect(screen.getAllByText('매표소에 도착했어요').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '다른 곳 길찾기' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '안내 끝내기' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: '소리 끄기' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '현위치 다시 찾기' })).not.toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
    expect(screen.queryByRole('note', { name: '열차 주의' })).not.toBeInTheDocument();
  });

  it('shows train safety guidance when the destination is a platform', () => {
    platformNumber = 11;
    render(<GuideScreen />);
    expect(screen.getByRole('note', { name: '열차 주의' })).toHaveTextContent('노란 안전선 뒤에서 기다려 주세요');
  });
});

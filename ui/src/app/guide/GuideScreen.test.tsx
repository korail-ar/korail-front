import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import GuideScreen from './GuideScreen';

vi.mock('@/components/StationMap/StationMap', () => ({ default: () => <div>지도</div> }));
vi.mock('@/view-models/useGuideViewModel', () => ({ default: () => ({
  canGuide: true,
  journey: { destinationLabel: '목적지', stepIndex: 0, steps: [{}], mode: 'normal', start: { id: 'test-start' },
    href: (path: string) => path },
  step: { kind: 'arrive', floor: '3F', text: '도착', detail: '목적지에 도착했어요.', points: [] },
  mapLayers: {},
  backHref: '/route',
  lostHref: '/camera',
  next: { href: '/arrive', label: '도착' },
}) }));

describe('GuideScreen narration', () => {
  it('상단 확성기 버튼으로 현재 음성을 끄고 다시 켠다', async () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [{ lang: 'ko-KR', name: 'Korean', localService: true }],
      speak, cancel, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    } });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true,
      value: class {
        voice = null;

        lang = '';

        rate = 1;

        pitch = 1;
      } });

    render(<GuideScreen />);
    expect(screen.getByText('1 / 1 단계 · 3층 · 일반 경로')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '길을 잃었어요' })).toHaveAttribute('href', '/camera');
    expect(speak).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: '음성 안내 끄기' }));
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(speak).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: '음성 안내 켜기' }));
    expect(speak).toHaveBeenCalledTimes(2);
  });
});

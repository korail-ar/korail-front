import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { NavigationRoute } from '@/lib/station/navigation';

import JourneyMap from './JourneyMap';

vi.mock('@/lib/station/floorCoordinates', () => ({
  toHtml3DRoute: () => ({ floors: ['3F'], legs: [] }),
}));

describe('JourneyMap', () => {
  it('passes the accessible route mode to the 3D map', () => {
    const { getByTitle } = render(<JourneyMap mode="accessible" navigation={{} as NavigationRoute}
      start={{ point: [0, 0], label: '출발' }}
      destination={{ point: [1, 1], label: '도착' }} />);
    const frame = getByTitle('대전역 3D 경로 지도') as HTMLIFrameElement;
    expect(frame).toHaveAttribute('src', '/last_map/대전역_3D.html?embedded=1&browse=1');
    const postMessage = vi.spyOn(frame.contentWindow!, 'postMessage');
    fireEvent.load(frame);
    expect(postMessage).toHaveBeenCalledWith({ type: 'korail:route',
      route: { floors: ['3F'], legs: [] }, mode: 'accessible' }, window.location.origin);
  });
});

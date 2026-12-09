import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import ManualStartScreen from './ManualStartScreen';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/station/useJourney', () => ({
  default: () => ({
    params: new URLSearchParams(),
    destinationLabel: '',
    href: (path: string, overrides?: Record<string, string>) => {
      const query = new URLSearchParams(overrides).toString();
      return query ? `${path}?${query}` : path;
    },
  }),
}));
vi.mock('@/view-models/useStartViewModel', () => ({
  default: () => ({ selectStart: vi.fn() }),
}));

it('수동으로 찾은 시설을 출발지로 정하고 도착지 검색으로 이동한다', async () => {
  render(<ManualStartScreen />);

  await userEvent.type(screen.getByRole('textbox', { name: '출발지 검색' }), '틈새라면');
  await userEvent.click(screen.getByText('틈새라면'));

  expect(push).toHaveBeenCalledWith('/search?start=facility%3A4011');
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import HomeScreen from './HomeScreen';

vi.mock('@/view-models/useHomeViewModel', () => ({ default: () => ({
  phase: 'done', view: '3d', startName: '대전역', startMarker: undefined,
  toggleView: vi.fn(), href: (path: string) => path,
}) }));
vi.mock('@/components/StationMap/StationMap', () => ({ default: () => <div>지도</div> }));

describe('Figma home to camera flow', () => {
  it('offers the camera location step before destination selection', () => {
    render(<HomeScreen />);
    expect(screen.getByRole('heading', { name: '먼저 현위치를 찾을게요' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /카메라로 현위치 찾기/ })).toHaveAttribute('href', '/camera');
  });
});

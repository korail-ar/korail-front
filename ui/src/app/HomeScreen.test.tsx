import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import HomeScreen from './HomeScreen';

const home = vi.hoisted<{ view: '3d' | '2d' }>(() => ({ view: '3d' }));
vi.mock('@/view-models/useHomeViewModel', () => ({ default: () => ({
  view: home.view, startName: '대전역', startMarker: undefined,
  toggleView: vi.fn(), href: (path: string) => path,
}) }));
vi.mock('@/components/StationMap/StationMap', () => ({ default: ({ floor }: { floor: string }) => <div data-testid="2d-map" data-floor={floor}>지도</div> }));

describe('Figma home to camera flow', () => {
  it('switches the 2D floor plan with the floor buttons', () => {
    home.view = '2d';
    render(<HomeScreen />);
    expect(screen.getByTestId('2d-map')).toHaveAttribute('data-floor', '3F');
    fireEvent.click(screen.getByRole('button', { name: '2F' }));
    expect(screen.getByTestId('2d-map')).toHaveAttribute('data-floor', '2F');
    expect(screen.getByRole('button', { name: '2F' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers the camera location step before destination selection', () => {
    render(<HomeScreen />);
    expect(screen.getByRole('heading', { name: '먼저 현위치를 찾을게요' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /카메라로 현위치 찾기/ })).toHaveAttribute('href', '/camera');
  });

  it('opens the full-screen 3D map from the expand icon and closes it', () => {
    home.view = '2d';
    render(<HomeScreen />);
    expect(screen.queryByRole('link', { name: '지도 크게 보기' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '지도 크게 보기' }));
    expect(screen.getByRole('region', { name: '대전역 층별 지도' })).toHaveClass('fixed');
    expect(screen.getByTitle('대전역 3D 층별 지도')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '층 선택' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '먼저 현위치를 찾을게요' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /카메라로 현위치 찾기/ })).toHaveAttribute('href', '/camera');
    fireEvent.click(screen.getByRole('button', { name: '큰 지도 닫기' }));
    expect(screen.getByRole('region', { name: '대전역 층별 지도' })).not.toHaveClass('fixed');
    expect(screen.getByRole('heading', { name: '먼저 현위치를 찾을게요' })).toBeInTheDocument();
  });
});

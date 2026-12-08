// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import useWalking from './useWalking';
import type { GuideStep } from './types';

const step: GuideStep = {
  kind: 'walk', floor: '3F', icon: 'arrow-up', text: '동광장 방향', sub: '', detail: '',
  points: [[1000, 1000], [1000, 800]],
};

afterEach(() => vi.unstubAllGlobals());

it('warns and stops advancing after three reversed steps using relative orientation', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { result } = renderHook(() => useWalking(step, 'east-route'));
  const orientation = (alpha: number) => {
    const event = new Event('deviceorientation');
    Object.defineProperties(event, { alpha: { value: alpha }, absolute: { value: false } });
    act(() => window.dispatchEvent(event));
  };
  const motion = (value: number, time: number) => {
    const event = new Event('devicemotion');
    Object.defineProperties(event, {
      accelerationIncludingGravity: { value: { x: value, y: 0, z: 0 } },
      timeStamp: { value: time },
    });
    act(() => window.dispatchEvent(event));
  };

  orientation(0);
  for (let i = 0; i < 8; i += 1) motion(9.8, i * 100);
  motion(13, 1000); // The first real step sets the forward reference.
  const firstMeters = result.current.meters;
  expect(firstMeters).toBeGreaterThan(0);
  orientation(180);
  [1400, 1800, 2200].forEach((time) => {
    motion(9, time - 100);
    motion(13, time);
  });
  expect(result.current.headingSource).toBe('relative');
  expect(result.current.reverseWarning).toBe(true);
  expect(result.current.meters).toBe(firstMeters + 1.4);
});

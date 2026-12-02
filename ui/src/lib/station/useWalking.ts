'use client';

import { useEffect, useRef, useState } from 'react';

import { detectStep, pathMeters, pathUntilMeters, pointAtMeters } from './walking';
import type { GuideStep, MapPoint } from './types';

type MotionPermission = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/** iOS requires this call inside the route button's click handler. */
export async function requestWalkingPermission(): Promise<void> {
  if (!('DeviceMotionEvent' in window)) return;
  const motion = DeviceMotionEvent as MotionPermission;
  try { await motion.requestPermission?.(); } catch { /* Guide reports missing sensor data. */ }
}

export default function useWalking(step: GuideStep | undefined, key: string) {
  const [status, setStatus] = useState<'checking' | 'walking' | 'unavailable'>('checking');
  const [meters, setMeters] = useState(0);
  const sensor = useRef({ baseline: 0, high: false, lastStep: 0, samples: 0 });
  const total = step?.points.length ? pathMeters(step.points, step.floor) : 0;
  const progress = Math.min(meters, total);
  const point: MapPoint | undefined = step?.points.length
    ? pointAtMeters(step.points, step.floor, progress) : undefined;
  const walked = step?.points.length ? pathUntilMeters(step.points, step.floor, progress) : undefined;

  useEffect(() => {
    sensor.current = { baseline: 0, high: false, lastStep: 0, samples: 0 };
    // Reset only when the confirmed guide step changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMeters(0);
    setStatus('checking');
  }, [key]);

  useEffect(() => {
    if (status !== 'checking' && status !== 'walking') return undefined;
    const timeout = window.setTimeout(() => {
      if (sensor.current.samples < 8) setStatus('unavailable');
    }, 3500);
    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || ![a.x, a.y, a.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      const magnitude = Math.hypot(a.x as number, a.y as number, a.z as number);
      sensor.current.samples += 1;
      if (sensor.current.samples === 1) sensor.current.baseline = magnitude;
      if (sensor.current.samples >= 8) setStatus('walking');
      if (sensor.current.samples < 8 || !step || step.kind === 'floor') return;
      if (detectStep(magnitude, event.timeStamp, sensor.current)) {
        setMeters((value) => Math.min(total, value + 0.7));
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => { window.clearTimeout(timeout); window.removeEventListener('devicemotion', onMotion); };
  }, [status, step, total]);

  return { status, meters: progress, total, point, walked };
}

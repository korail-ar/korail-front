'use client';

import { useEffect, useRef, useState } from 'react';

import { findStartPoint } from './data';
import { findRouteNode } from './route';
import {
  detectStep, gateDirection, oppositeRelativeHeading, oppositeRouteHeading,
  pathMeters, pathUntilMeters, pointAtMeters, routeBearing,
  updateReverseSteps,
} from './walking';
import type { GuideStep, MapPoint } from './types';

type MotionPermission = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};
type OrientationPermission = typeof DeviceOrientationEvent & {
  requestPermission?: (absolute?: boolean) => Promise<'granted' | 'denied'>;
};
type CompassEvent = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};

const eastGate = findRouteNode(findStartPoint('east-gate').nodeId);
const westGate = findRouteNode(findStartPoint('west-gate').nodeId);

/** iOS requires this call inside the route button's click handler. */
export async function requestWalkingPermission(): Promise<void> {
  const requests: Promise<unknown>[] = [];
  try {
    if ('DeviceMotionEvent' in window) {
      const motion = DeviceMotionEvent as MotionPermission;
      if (motion.requestPermission) requests.push(motion.requestPermission());
    }
    if ('DeviceOrientationEvent' in window) {
      const orientation = DeviceOrientationEvent as OrientationPermission;
      if (orientation.requestPermission) requests.push(orientation.requestPermission(true));
    }
    await Promise.allSettled(requests);
  } catch { /* Guide reports missing sensor data. */ }
}

export default function useWalking(step: GuideStep | undefined, key: string) {
  const [status, setStatus] = useState<'checking' | 'walking' | 'unavailable'>('checking');
  const [meters, setMeters] = useState(0);
  const [reverseWarning, setReverseWarning] = useState(false);
  const [headingSource, setHeadingSource] = useState<'checking' | 'absolute' | 'relative' | 'unavailable'>('checking');
  const sensor = useRef({ baseline: 0, high: false, lastStep: 0, samples: 0,
    heading: NaN, headingAt: 0, relativeStart: NaN, source: 'checking',
    reverseSteps: 0, forwardSteps: 0, blocked: false });
  const total = step?.points.length ? pathMeters(step.points, step.floor) : 0;
  const direction = step?.floor === '3F' && eastGate && westGate
    ? gateDirection(step.points, eastGate, westGate) : null;
  const expectedBearing = step && eastGate && westGate
    ? routeBearing(step.points, eastGate, westGate) : null;
  const progress = Math.min(meters, total);
  const point: MapPoint | undefined = step?.points.length
    ? pointAtMeters(step.points, step.floor, progress) : undefined;
  const walked = step?.points.length ? pathUntilMeters(step.points, step.floor, progress) : undefined;

  useEffect(() => {
    sensor.current = { baseline: 0, high: false, lastStep: 0, samples: 0,
      heading: NaN, headingAt: 0, relativeStart: NaN, source: 'checking',
      reverseSteps: 0, forwardSteps: 0, blocked: false };
    // Reset only when the confirmed guide step changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMeters(0);
    setStatus('checking');
    setReverseWarning(false);
    setHeadingSource('checking');
  }, [key]);

  useEffect(() => {
    if (status !== 'checking' && status !== 'walking') return undefined;
    const timeout = window.setTimeout(() => {
      if (sensor.current.samples < 8) setStatus('unavailable');
      if (sensor.current.source === 'checking') setHeadingSource('unavailable');
    }, 3500);
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (expectedBearing === null) return;
      const compass = event as CompassEvent;
      let heading = compass.webkitCompassHeading;
      const poorCompass = typeof heading === 'number' && (compass.webkitCompassAccuracy ?? 0) > 60;
      if (poorCompass) {
        heading = undefined;
      }
      if (!poorCompass && typeof heading !== 'number' && event.absolute
        && typeof event.alpha === 'number') {
        heading = (360 - event.alpha) % 360;
      }
      if (typeof heading === 'number' && Number.isFinite(heading)) {
        sensor.current.source = 'absolute';
        setHeadingSource('absolute');
      } else if (sensor.current.source !== 'absolute' && typeof event.alpha === 'number'
        && Number.isFinite(event.alpha)) {
        heading = event.alpha;
        sensor.current.source = 'relative';
        setHeadingSource('relative');
      } else return;
      sensor.current.heading = heading;
      sensor.current.headingAt = performance.now();
    };
    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || ![a.x, a.y, a.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      const magnitude = Math.hypot(a.x as number, a.y as number, a.z as number);
      sensor.current.samples += 1;
      if (sensor.current.samples === 1) sensor.current.baseline = magnitude;
      if (sensor.current.samples >= 8) setStatus('walking');
      if (sensor.current.samples < 8 || !step || step.kind === 'floor') return;
      if (detectStep(magnitude, event.timeStamp, sensor.current)) {
        let opposite: boolean | null = null;
        if (expectedBearing !== null && performance.now() - sensor.current.headingAt < 2000) {
          if (sensor.current.source === 'absolute') {
            opposite = oppositeRouteHeading(expectedBearing, sensor.current.heading);
          } else if (Number.isFinite(sensor.current.relativeStart)) {
            // ponytail: relative heading cannot catch a wrong first direction; use a confirmed landmark bearing when available.
            opposite = oppositeRelativeHeading(sensor.current.relativeStart, sensor.current.heading);
          } else {
            sensor.current.relativeStart = sensor.current.heading;
          }
        }
        if (updateReverseSteps(sensor.current, opposite)) {
          setReverseWarning(true);
          return;
        }
        setReverseWarning(false);
        setMeters((value) => Math.min(total, value + 0.7));
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('deviceorientationabsolute', onOrientation);
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('deviceorientationabsolute', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [status, step, total, expectedBearing]);

  return { status, meters: progress, total, point, walked, direction, reverseWarning, headingSource };
}

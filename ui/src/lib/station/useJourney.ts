'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';

import { DEFAULT_START, findPlace, findPlatform, findStartPoint } from './data';
import { findRoute } from './route';
import { buildJourneyMilestones, buildSteps, type Journey3Point } from './steps';
import type { GuideStep, Route, StartPoint, StationPlace } from './types';

export type JourneyParam =
  | 'start' | 'to' | 'platform' | 'step' | 'q' | 'category' | 'next' | 'mode';

/** 화면에 보이는 이동 옵션. 'accessible'은 엘리베이터만 쓰는 교통약자 경로다. */
export type JourneyMode = 'normal' | 'accessible';

export function journeyMode(value: string | null): JourneyMode {
  return value === 'accessible' ? 'accessible' : 'normal';
}

/**
 * 화면 사이를 이동할 때 출발 위치(start)·목적지(to)·타는 곳(platform)을 주소에 담아 넘긴다.
 * QR 코드는 `/?start=<id>` 주소를 담으므로, 새로 고침하거나 공유해도 같은 안내가 열린다.
 */
export function buildHref(
  path: string,
  current: URLSearchParams,
  overrides: Partial<Record<JourneyParam, string | number | null>> = {},
  keep: readonly JourneyParam[] = ['start'],
): string {
  const params = new URLSearchParams();
  keep.forEach((key) => {
    const value = current.get(key);
    if (value !== null) {
      params.set(key, value);
    }
  });
  Object.entries(overrides).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '') {
      params.delete(key);
    } else {
      params.set(key, String(value));
    }
  });
  if (params.get('start') === DEFAULT_START.id) {
    params.delete('start');
  }
  // 기본 이동 옵션은 주소에 남기지 않는다.
  if (params.get('mode') === 'normal') params.delete('mode');
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export type JourneyStatus = 'ok' | 'no-destination' | 'no-route';

export interface Journey {
  params: URLSearchParams;
  start: StartPoint;
  destination: StationPlace | undefined;
  platformNumber: number | undefined;
  /** 이동 옵션. 바꾸면 경로를 다시 찾고, 없으면 다른 옵션으로 바꾸지 않고 경로 없음으로 둔다. */
  mode: JourneyMode;
  route: Route | null;
  steps: GuideStep[];
  stepIndex: number;
  /** 여정 표시(QR 출발 → 경유 → 도착) */
  milestones: Journey3Point;
  /** 화면에 쓰는 목적지 이름. 타는 곳 경로는 'N번 승강장' */
  destinationLabel: string;
  status: JourneyStatus;
  href: (
    path: string,
    overrides?: Partial<Record<JourneyParam, string | number | null>>,
    keep?: readonly JourneyParam[],
  ) => string;
}

export function getStepIndex(value: string | null, stepCount: number): number {
  const index = Number(value ?? 0);
  if (!Number.isInteger(index) || index < 0) {
    return 0;
  }
  return Math.min(index, Math.max(stepCount - 1, 0));
}

/** 주소의 출발 위치·목적지로 경로와 안내 단계를 계산한다. 모든 계산은 기기 안에서 한다. */
export default function useJourney(): Journey {
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const params = new URLSearchParams(queryString);
  const mode = journeyMode(params.get('mode'));
  const routeKey = [params.get('start'), params.get('to'), params.get('platform'), mode].join('|');

  const plan = useMemo(() => {
    const start = findStartPoint(params.get('start'));
    const destination = findPlace(params.get('to'));
    const platformNumber = findPlatform(params.get('platform'))?.number;
    const route = destination?.routeNodeId
      ? findRoute(start.nodeId, destination.routeNodeId, destination.floor,
        mode === 'accessible' ? 'ACCESSIBLE' : 'NORMAL', start.floor)
      : null;
    const steps =
      route && destination
        ? buildSteps(route, { startName: start.name, destination, platformNumber })
        : [];

    const destinationLabel = platformNumber
      ? `${platformNumber}번 승강장`
      : (destination?.name ?? '');
    const milestones = buildJourneyMilestones(steps, start.name, destinationLabel);

    let status: JourneyStatus = 'ok';
    if (!destination) {
      status = 'no-destination';
    } else if (!route) {
      status = 'no-route';
    }

    return {
      start,
      destination,
      platformNumber,
      route,
      steps,
      milestones,
      destinationLabel,
      status,
    };
  // The route depends on start, destination and platform, never on the next-button step index.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);
  return {
    ...plan,
    mode,
    params,
    stepIndex: getStepIndex(params.get('step'), plan.steps.length),
    href: (path, overrides, keep) => buildHref(path, params, overrides, keep),
  };
}

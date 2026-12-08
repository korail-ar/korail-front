import { JOURNEY_KEYS } from './data';
import type { Journey } from './useJourney';

/**
 * 이동 옵션 선택지와 이동할 주소. 화면(임시 버튼)과 분리한 로직이라
 * 최종 디자인이 바뀌어도 그대로 쓴다.
 */
export function modeOptions(journey: Journey, path: string) {
  const keep = path.startsWith('/guide') ? [...JOURNEY_KEYS, 'step' as const] : JOURNEY_KEYS;
  return [
    { id: 'normal', label: '일반 경로', description: '가장 빠른 길', href: journey.href(path, { mode: 'normal' }, keep) },
    { id: 'accessible', label: '교통약자 경로', description: '승강기만 · 계단 없음',
      href: journey.href(path, { mode: 'accessible' }, keep) },
  ];
}

/** 교통약자 경로에서 화면에 알릴 확인 필요 사항(같은 층 단차 등) */
export function accessibilityNotes(journey: Journey): string[] {
  if (journey.mode !== 'accessible') return [];
  return journey.route?.navigation?.validation.warnings.filter((warning) =>
    warning.includes('단차') || warning.includes('출입구')) ?? [];
}

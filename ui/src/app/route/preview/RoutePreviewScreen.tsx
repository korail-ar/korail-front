'use client';

import { useState } from 'react';

import AppBar from '@/components/AppBar/AppBar';
import Button from '@/components/Button/Button';
import JourneyMap from '@/components/JourneyMap/JourneyMap';
import FloorDropdown from '@/components/MapControl/FloorDropdown';
import OptionGroup from '@/components/JourneyOptions/JourneyOptions';
import RouteError from '@/components/RouteError/RouteError';
import ScreenBody from '@/components/ScreenBody/ScreenBody';
import { FLOOR_LABELS, JOURNEY_KEYS, MAP_FLOORS } from '@/lib/station/data';
import { accessibilityNotes, modeOptions } from '@/lib/station/journeyOptions';
import useRouteViewModel from '@/view-models/useRouteViewModel';

const CONNECTOR_NAMES = {
  elevator: '승강기',
  escalator: '에스컬레이터',
  stairs: '계단',
  ramp: '경사로',
} as const;

/** W06 · 경로 미리보기 */
export default function RoutePreviewScreen() {
  const vm = useRouteViewModel();
  const [selectedFloor, setSelectedFloor] = useState('all');
  const { destination, steps, destinationLabel, start, route } = vm.journey;

  if (!vm.canGuide || !destination) {
    return <RouteError journey={vm.journey} returnPath="/route" />;
  }

  return (
    <>
      <AppBar
        title={`${destinationLabel}까지 · 경로 확인`}
        backHref={vm.journey.href('/route', {}, JOURNEY_KEYS)}
        action={<FloorDropdown floors={['all', ...MAP_FLOORS]} value={selectedFloor}
          onChange={setSelectedFloor} accessible={vm.journey.mode === 'accessible'}
          showBackdrop className="relative z-50 w-11" />}
        className="relative bg-surface"
      />
      <JourneyMap fill {...vm.mapLayers} navigation={route?.navigation} mode={vm.journey.mode}
        showFloorControl={false} selectedFloor={selectedFloor} />
      <ScreenBody
        variant="panel"
        className="relative z-10 -mt-5 shrink-0 gap-3.5 rounded-t-[20px] bg-surface pt-3 shadow-[0_-4px_16px_rgba(26,38,77,0.12)]"
      >
        <div aria-hidden className="mx-auto h-1 w-9 shrink-0 rounded-full bg-[#d6dce6]" />
        <OptionGroup
          label="이동 옵션"
          options={modeOptions(vm.journey, '/route/preview')}
          value={vm.journey.mode}
        />
        <div className="flex flex-col gap-1.5">
          <p className="flex items-baseline gap-2">
            <strong className="text-[22px] font-bold text-ink">약 {route?.minutes ?? '—'}분</strong>
            <span className="text-[14px] text-ink-sub">
              · {steps.length}단계 · 약 {route ? Math.trunc(route.meters) : '—'}m
            </span>
          </p>
          <p className="text-[14px] font-medium text-ink">
            {`${FLOOR_LABELS[start.floor ?? '3F']} ${start.name} → ${FLOOR_LABELS[destination.floor]} ${destinationLabel}`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {route?.navigation?.floorSegments
              .filter((segment) => segment.kind === 'transfer')
              .map((segment) => (
                <span
                  key={segment.id}
                  className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-bold whitespace-nowrap ${vm.journey.mode === 'accessible' ? 'bg-[#eaf5ef] text-[#2b6447]' : 'bg-brand-tint text-brand-press'}`}
                >
                  {`${CONNECTOR_NAMES[segment.connectorType]} (${segment.fromFloor.replace('F', '층')}`}
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 shrink-0 fill-none stroke-current stroke-[1.5]">
                    <path d="M2 8h12M5 5 2 8l3 3m6-6 3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {`${segment.toFloor.replace('F', '층')})`}
                </span>
              ))}
          </div>
        </div>
        {accessibilityNotes(vm.journey).map((note) => (
          <p key={note} className="text-note text-ink-sub">
            {note}
          </p>
        ))}
        <Button
          fullWidth
          icon="pin"
          onClick={vm.startGuide}
          className={
            vm.journey.mode === 'accessible'
              ? 'bg-[#489d72] hover:bg-[#397e5c] active:bg-[#2b6447]'
              : undefined
          }
        >
          안내 시작
        </Button>
      </ScreenBody>
    </>
  );
}


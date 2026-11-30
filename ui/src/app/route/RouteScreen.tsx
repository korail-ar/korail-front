'use client';

import AppBar from '@/components/AppBar/AppBar';
import JourneyMilestones from '@/components/JourneyMilestones/JourneyMilestones';
import JourneyMap from '@/components/JourneyMap/JourneyMap';
import OptionGroup from '@/components/JourneyOptions/JourneyOptions';
import RouteError from '@/components/RouteError/RouteError';
import RouteSummary from '@/components/RouteSummary/RouteSummary';
import ScreenBody from '@/components/ScreenBody/ScreenBody';
import { FLOOR_LABELS, ROUTE_MAP_CAPTION } from '@/lib/station/data';
import { accessibilityNotes, modeOptions } from '@/lib/station/journeyOptions';
import useRouteViewModel from '@/view-models/useRouteViewModel';

/** 지나는 층을 순서대로(같은 층 연속은 한 번): 예 '3층 → 2층 → 1층' */
function floorSummary(floors: readonly (keyof typeof FLOOR_LABELS)[]): string {
  return floors.filter((floor, index) => floor !== floors[index - 1])
    .map((floor) => FLOOR_LABELS[floor]).join(' → ');
}

/** W06 · 경로 미리보기 */
export default function RouteScreen() {
  const vm = useRouteViewModel();
  const { destination, steps, milestones, destinationLabel, start, route } = vm.journey;

  if (!vm.canGuide || !destination) {
    return <RouteError journey={vm.journey} returnPath="/route" />;
  }

  return (
    <>
      <AppBar title={`${destinationLabel}까지 경로 확인`} backHref={vm.backHref} />
      <JourneyMap fill {...vm.mapLayers}
        navigation={route?.navigation} caption={ROUTE_MAP_CAPTION} />
      <ScreenBody variant="panel">
        <OptionGroup label="이동 옵션" options={modeOptions(vm.journey, '/route')}
          value={vm.journey.mode} className="mt-4" />
        {accessibilityNotes(vm.journey).map((note) => (
          <p key={note} className="mt-2 text-note text-ink-sub">{note}</p>
        ))}
        <JourneyMilestones milestones={milestones.milestones} current={0} className="mt-4" />
        <RouteSummary
          from={start.name}
          to={destinationLabel}
          // 거리·시간은 현장 확인 전이라 단계 수만 보여준다(Figma W06 · 2026-11-25).
          time={`${steps.length}단계 안내`}
          distance={`${floorSummary(route?.floorPaths.map((path) => path.floor) ?? [])} · 거리·시간 확인 예정`}
          stepCount={steps.length}
          floor={FLOOR_LABELS[destination.floor]}
          onAction={vm.startGuide}
          className="mt-4"
        />
        {destination.isApproximate && (
          <p className="mt-2 text-note text-ink-sub">
            시설 입구 정보가 없어 가장 가까운 통로까지 안내해요.
          </p>
        )}
      </ScreenBody>
    </>
  );
}

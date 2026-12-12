'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import AppBar from '@/components/AppBar/AppBar';
import GuideMapActions from '@/components/GuideMapActions/GuideMapActions';
import FloorDropdown from '@/components/MapControl/FloorDropdown';
import StationMap from '@/components/StationMap/StationMap';
import { buttonClassNames } from '@/components/Button/Button';
import RouteError from '@/components/RouteError/RouteError';
import ScreenBody from '@/components/ScreenBody/ScreenBody';
import StepBar from '@/components/StepBar/StepBar';
import StepNarration from '@/components/StepNarration/StepNarration';
import Tag from '@/components/Tag/Tag';
import cn from '@/lib/cn';
import { FLOOR_LABELS, MAP_FLOORS, type MapFloor } from '@/lib/station/data';
import withJosa from '@/lib/station/josa';
import useWalking from '@/lib/station/useWalking';
import useGuideViewModel from '@/view-models/useGuideViewModel';

const CONNECTOR_LABELS = { stairs: '계단', escalator: '에스컬레이터',
  elevator: '승강기', ramp: '경사로' } as const;

/** W09 · 경로 중간의 층 이동(계단·에스컬레이터·엘리베이터) */
function TransferView({ vm, narrationEnabled, mapActions, floorAction, selectedFloor }: {
  vm: ReturnType<typeof useGuideViewModel>;
  narrationEnabled: boolean;
  mapActions: ReactNode;
  floorAction: ReactNode;
  selectedFloor: MapFloor;
}) {
  const { destinationLabel } = vm.journey;
  const { step } = vm;
  const { transfer } = step;
  if (!transfer) return null;
  const from = FLOOR_LABELS[transfer.from];
  const to = FLOOR_LABELS[transfer.to];
  const connector = CONNECTOR_LABELS[transfer.connector];
  const direction = Number(transfer.to[0]) > Number(transfer.from[0]) ? '↑' : '↓';

  return (
    <>
      <AppBar
        title={`${destinationLabel}까지`}
        backHref={vm.backHref}
        action={floorAction}
      />
      <StationMap
        fill
        accessibleRoute={vm.journey.mode === 'accessible'}
        routeByFloor={vm.mapLayers.routeByFloor}
        floor={selectedFloor}
        showFloorControl={false}
        start={vm.mapLayers.start}
        floorPoint={{ point: step.points[0], label: `${connector} ${direction} ${transfer.to}`, floor: step.floor }}
        focus={vm.focus}
        floorControlVariant="dropdown"
        showZoomControl={false}
        recenterPlacement="none"
        overlay={mapActions}
      />
      <ScreenBody variant="panel">
        <Tag label={step.sub} variant="info" className="mt-5 self-start bg-transparent" />
        <h2 className="mt-4 text-title text-ink">{`${withJosa(to, '으로')} 이동해 주세요`}</h2>
        <p className="mt-3 text-body text-ink-sub">{step.detail}</p>
        <StepNarration text={step.detail} enabled={narrationEnabled} />
        <p className="mt-4 rounded-md border border-line bg-surface px-3 py-3 text-note text-ink-sub">
          {`${from}에서 타고 ${to}에서 내린 뒤, 지도에서 ${to} 경로를 이어서 확인해요.`}
        </p>
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true), 'mt-6',
          vm.journey.mode === 'accessible' && 'bg-route-accessible hover:bg-[#397e5c]')}>
          {`${to}에 도착했어요`}
        </Link>
        <Link href={vm.backHref} className={cn(buttonClassNames('text', true), 'mt-1')}>
          이전 지점으로
        </Link>
      </ScreenBody>
    </>
  );
}

/** W09 · 층 이동이 필요할 때(승강장 경로의 마지막 단계) */
function FloorChangeView({ vm, narrationEnabled, mapActions, floorAction, selectedFloor }: {
  vm: ReturnType<typeof useGuideViewModel>;
  narrationEnabled: boolean;
  mapActions: ReactNode;
  floorAction: ReactNode;
  selectedFloor: MapFloor;
}) {
  const { destination, destinationLabel } = vm.journey;
  const { step } = vm;
  if (step?.transfer) return <TransferView vm={vm} narrationEnabled={narrationEnabled}
    mapActions={mapActions} floorAction={floorAction} selectedFloor={selectedFloor} />;
  const connector = destination?.name ?? '승강장 연결통로';

  return (
    <>
      <AppBar title="층 이동이 필요해요" backHref={vm.floorBackHref}
        action={floorAction}
        />
      <StationMap
        fill
        accessibleRoute={vm.journey.mode === 'accessible'}
        routeByFloor={vm.mapLayers.routeByFloor}
        floor={selectedFloor}
        showFloorControl={false}
        start={vm.mapLayers.start}
        floorPoint={
          vm.mapLayers.destination && { point: vm.mapLayers.destination.point, label: connector }
        }
        focus={vm.focus}
        floorControlVariant="dropdown"
        showZoomControl={false}
        recenterPlacement="none"
        overlay={mapActions}
      />
      <ScreenBody variant="panel">
        <Tag
          label={`${destinationLabel} 방향 · 3F → 승강장`}
          variant="info"
          className="mt-5 self-start bg-transparent"
        />
        <h2 className="mt-4 text-title text-ink">
          {`${withJosa(destinationLabel, '으로')} 내려가야 해요`}
        </h2>
        <p className="mt-3 text-body whitespace-pre-line text-ink-sub">
          {`${connector}의 계단·에스컬레이터나 승강기로\n승강장에 내려가 주세요.`}
        </p>
        <StepNarration
          text={`${connector}의 계단이나 에스컬레이터, 또는 승강기로 승강장에 내려가 주세요.`}
          enabled={narrationEnabled}
        />
        <p className="mt-4 rounded-md border border-line bg-surface px-3 py-3 text-note whitespace-pre-line text-ink-sub">
          {'타는 곳 표지판을 확인한 뒤 계속해 주세요.\n승강기 C: 재확인 필요 · 경로 제외'}
        </p>
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true), 'mt-6',
          vm.journey.mode === 'accessible' && 'bg-route-accessible hover:bg-[#397e5c]')}>
          이동 후 계속하기
        </Link>
      </ScreenBody>
    </>
  );
}

/** W07 · 지도 길안내 */
export default function GuideScreen() {
  const router = useRouter();
  const vm = useGuideViewModel();
  const autoAdvancedStep = useRef<string | null>(null);
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [floorSelection, setFloorSelection] = useState<{ stepIndex: number; floor: MapFloor } | null>(null);
  const { destinationLabel, stepIndex, steps } = vm.journey;
  const stepKind = vm.step?.kind;
  const selectedFloor = floorSelection?.stepIndex === stepIndex
    ? floorSelection.floor : vm.step?.floor ?? '3F';
  const walking = useWalking(vm.step, `${vm.journey.start?.id ?? ''}|${destinationLabel}|${vm.journey.mode}|${stepIndex}`);

  useEffect(() => {
    if (stepKind !== 'walk' || stepIndex >= steps.length - 1
      || walking.status !== 'walking' || walking.total < 3
      || walking.meters < Math.max(2, walking.total - 2)) return undefined;

    const stepKey = `${vm.journey.start?.id ?? ''}|${destinationLabel}|${stepIndex}`;
    if (autoAdvancedStep.current === stepKey) return undefined;
    const timer = window.setTimeout(() => {
      if (autoAdvancedStep.current === stepKey) return;
      autoAdvancedStep.current = stepKey;
      router.replace(vm.next.href);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [router, stepKind, vm.next.href, vm.journey.start?.id, destinationLabel,
    stepIndex, steps.length, walking.status, walking.total, walking.meters]);

  if (!vm.canGuide || !vm.step) {
    return <RouteError journey={vm.journey} returnPath="/route" />;
  }

  const mapActions = (
    <GuideMapActions enabled={narrationEnabled}
      onToggle={() => setNarrationEnabled((enabled) => !enabled)}
      cameraHref={vm.lostHref} />
  );
  const floorAction = (
    <FloorDropdown floors={MAP_FLOORS} value={selectedFloor}
      onChange={(floor) => setFloorSelection({ stepIndex, floor: floor as MapFloor })}
      accessible={vm.journey.mode === 'accessible'}
      showBackdrop
      className="relative z-50 w-11" />
  );
  const { step } = vm;
  const nextTransfer = steps[stepIndex + 1]?.transfer;
  let actionLabel = '다음 지점에 왔어요';
  if (nextTransfer) actionLabel = `${CONNECTOR_LABELS[nextTransfer.connector]} 앞에 왔어요`;
  if (step.kind === 'arrive') actionLabel = '안내 끝내기';
  let instructionText = step.detail;
  if (step.landmark) {
    instructionText = `‘${step.landmark}’ 간판을 비춰주세요 · ${nextTransfer
      ? `바로 옆이 ${CONNECTOR_LABELS[nextTransfer.connector]}` : step.text}`;
  }
  if (step.kind === 'floor') {
    return <FloorChangeView vm={vm} narrationEnabled={narrationEnabled}
      mapActions={mapActions} floorAction={floorAction} selectedFloor={selectedFloor} />;
  }

  let walkingMessage = '센서 데이터를 확인하는 중이에요.';
  if (walking.status === 'walking') {
    walkingMessage = `추정 이동 ${Math.round(walking.meters)}m · 이 구간 약 ${Math.max(0, Math.ceil(walking.total - walking.meters))}m 남음`;
  } else if (walking.status === 'unavailable') {
    walkingMessage = '동작 센서를 사용할 수 없어요. 현장 지점을 확인하며 진행해 주세요.';
  }

  return (
    <>
      <AppBar
        title={`${destinationLabel}까지`}
        backHref={vm.backHref}
        action={floorAction}
      />
      <StationMap
        fill
        accessibleRoute={vm.journey.mode === 'accessible'}
        {...vm.mapLayers}
        floor={selectedFloor}
        showFloorControl={false}
        stepPoint={vm.stepPoint}
        currentPoint={walking.point ? { point: walking.point, floor: step.floor } : undefined}
        walked={walking.walked}
        focus={vm.focus}
        focusInsets={{ top: 110, bottom: 48, left: 24, right: 24 }}
        floorControlVariant="dropdown"
        showZoomControl={false}
        recenterPlacement="none"
        overlay={
          <>
            {step.kind === 'arrive' ? (
              <div role="status" className="pointer-events-none absolute top-2 right-3 left-3 z-10 flex items-center gap-3 rounded-lg border border-[#dce9e1] bg-white px-3 py-2 shadow-float">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#24a77b] text-white">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-[2.5]">
                    <path d="m5 12 4 4L19 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-[13px] font-bold text-ink">{`${destinationLabel}에 도착했어요`}</span>
                  <span className="text-[11px] text-ink-sub">목적지에 도착했습니다</span>
                </span>
              </div>
            ) : (
              <StepBar
                text={step.text}
                sub={step.sub}
                variant="floating"
                className={cn('pointer-events-none absolute top-5 right-16 left-5 z-10',
                  vm.journey.mode === 'accessible' ? 'bg-route-accessible/90' : 'bg-brand/90')}
              />
            )}
            {step.kind !== 'arrive' && mapActions}
          </>
        }
      />
      <ScreenBody variant="panel"
        className="relative z-10 shrink-0 gap-2.5 rounded-t-[24px] bg-surface pt-4 pb-[30px] shadow-[0_-4px_20px_rgba(0,0,0,0.12)]">
        <div className="flex w-full gap-1" aria-hidden>
          {steps.map((item, index) => {
            let color = 'bg-[#e3e8f0]';
            if (index < stepIndex) {
              color = vm.journey.mode === 'accessible' ? 'bg-route-accessible' : 'bg-brand';
            } else if (index === stepIndex) {
              color = vm.journey.mode === 'accessible' ? 'bg-[#8fc7a9]' : 'bg-[#afc0fc]';
            }
            return (
              // 안내 단계는 생성 후 순서가 바뀌지 않는다.
              // eslint-disable-next-line react/no-array-index-key
              <span key={`${index}-${item.text}`}
                className={cn('h-[5px] min-w-0 flex-1 rounded-full', color)} />
            );
          })}
        </div>
        <p className="text-[13px] font-medium text-[#6b7280]">
          {`${stepIndex + 1} / ${steps.length} 단계 · ${FLOOR_LABELS[step.floor]} · ${vm.journey.mode === 'accessible' ? '교통약자 경로' : '일반 경로'}`}
        </p>
        <p className="text-[15px] font-bold leading-5 text-ink">
          {instructionText}
        </p>
        <p className="sr-only" aria-live="polite">{walkingMessage}</p>
        {walking.status === 'unavailable' && (
          <p className="text-note text-ink-sub">동작 센서를 사용할 수 없어요. 현장 지점을 확인하며 진행해 주세요.</p>
        )}
        {walking.direction && walking.headingSource === 'unavailable' && (
          <p className="text-note text-ink-sub">방향 센서 신호가 없어 반대 방향을 자동으로 확인할 수 없어요.</p>
        )}
        {walking.reverseWarning && (
          <p role="alert" className="rounded-md bg-amber-100 px-3 py-2 text-note text-danger">
            반대 방향으로 걷는 것 같아요. 동광장·서광장 표지판과 이동 방향을 확인해 주세요.
          </p>
        )}
        <StepNarration text={step.detail} enabled={narrationEnabled && step.kind !== 'arrive'} />
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true),
          vm.journey.mode === 'accessible' && 'bg-route-accessible hover:bg-[#397e5c]')}>
          {actionLabel}
        </Link>
        <div className="flex min-h-10 items-center justify-between">
          {stepIndex === 0 ? (
            <span aria-disabled="true" className="rounded-full bg-[#f7f8fa] px-3 py-2 text-[13px] font-bold text-ink">
              ‹ 이전 단계
            </span>
          ) : (
            <Link href={vm.backHref} className="rounded-full bg-[#f7f8fa] px-3 py-2 text-[13px] font-bold text-ink">
              ‹ 이전 단계
            </Link>
          )}
          {step.kind === 'arrive' && (
            <Link href={vm.searchHref} className="py-2 text-[13px] font-medium text-brand-press">
              다른 곳 길찾기
            </Link>
          )}
        </div>
      </ScreenBody>
    </>
  );
}

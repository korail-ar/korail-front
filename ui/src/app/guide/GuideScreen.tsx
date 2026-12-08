'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';

import AppBar from '@/components/AppBar/AppBar';
import IconButton from '@/components/IconButton/IconButton';
import StationMap from '@/components/StationMap/StationMap';
import OptionGroup from '@/components/JourneyOptions/JourneyOptions';
import { buttonClassNames } from '@/components/Button/Button';
import RouteError from '@/components/RouteError/RouteError';
import ScreenBody from '@/components/ScreenBody/ScreenBody';
import StepBar from '@/components/StepBar/StepBar';
import Tag from '@/components/Tag/Tag';
import cn from '@/lib/cn';
import { FLOOR_LABELS, ROUTE_MAP_CAPTION } from '@/lib/station/data';
import withJosa from '@/lib/station/josa';
import useWalking from '@/lib/station/useWalking';
import { modeOptions } from '@/lib/station/journeyOptions';
import useGuideViewModel from '@/view-models/useGuideViewModel';

function StepNarration({ text, enabled }: { text: string; enabled: boolean }) {
  useEffect(() => {
    if (!enabled || !('speechSynthesis' in window)) return undefined;
    const speech = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.rate = 0.88;
    utterance.pitch = 1.05;
    let started = false;
    const speak = () => {
      if (started) return;
      started = true;
      const voices = speech
        .getVoices()
        .filter((voice) => voice.lang.toLowerCase().startsWith('ko'));
      utterance.voice =
        voices.find((voice) => /natural|neural|premium|enhanced/i.test(voice.name)) ??
        voices.find((voice) => !voice.localService) ??
        voices[0] ??
        null;
      speech.cancel();
      speech.speak(utterance);
    };
    if (speech.getVoices().length > 0) speak();
    else speech.addEventListener('voiceschanged', speak);
    const fallback = window.setTimeout(speak, 1200);
    return () => {
      window.clearTimeout(fallback);
      speech.removeEventListener('voiceschanged', speak);
      speech.cancel();
    };
  }, [text, enabled]);

  return null;
}

/** W09 · 경로 중간의 층 이동(계단·에스컬레이터·엘리베이터) */
function TransferView({ vm, narrationEnabled, narrationAction }: {
  vm: ReturnType<typeof useGuideViewModel>;
  narrationEnabled: boolean;
  narrationAction: ReactNode;
}) {
  const { destinationLabel, stepIndex, steps } = vm.journey;
  const { step } = vm;
  const { transfer } = step;
  if (!transfer) return null;
  const from = FLOOR_LABELS[transfer.from];
  const to = FLOOR_LABELS[transfer.to];

  return (
    <>
      <AppBar
        title={`${destinationLabel}까지 · ${stepIndex + 1} / ${steps.length}`}
        backHref={vm.backHref}
        action={narrationAction}
      />
      <StationMap
        fill
        routeByFloor={vm.mapLayers.routeByFloor}
        floor={step.floor}
        start={vm.mapLayers.start}
        floorPoint={{ point: step.points[0], label: step.text, floor: step.floor }}
        focus={vm.focus}
        caption={ROUTE_MAP_CAPTION}
      />
      <ScreenBody variant="panel">
        <Tag label={step.sub} variant="info" className="mt-5 self-start bg-transparent" />
        <h2 className="mt-4 text-title text-ink">{`${withJosa(to, '으로')} 이동해 주세요`}</h2>
        <p className="mt-3 text-body text-ink-sub">{step.detail}</p>
        <StepNarration text={step.detail} enabled={narrationEnabled} />
        <p className="mt-4 rounded-md border border-line bg-surface px-3 py-3 text-note text-ink-sub">
          {`${from}에서 타고 ${to}에서 내린 뒤, 지도에서 ${to} 경로를 이어서 확인해요.`}
        </p>
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true), 'mt-6')}>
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
function FloorChangeView({ vm, narrationEnabled, narrationAction }: {
  vm: ReturnType<typeof useGuideViewModel>;
  narrationEnabled: boolean;
  narrationAction: ReactNode;
}) {
  const { destination, destinationLabel } = vm.journey;
  const { step } = vm;
  if (step?.transfer) return <TransferView vm={vm} narrationEnabled={narrationEnabled}
    narrationAction={narrationAction} />;
  const connector = destination?.name ?? '승강장 연결통로';

  return (
    <>
      <AppBar title="층 이동이 필요해요" backHref={vm.floorBackHref}
        action={narrationAction} />
      <StationMap
        fill
        routeByFloor={vm.mapLayers.routeByFloor}
        floor={step?.floor}
        start={vm.mapLayers.start}
        floorPoint={
          vm.mapLayers.destination && { point: vm.mapLayers.destination.point, label: connector }
        }
        focus={vm.focus}
        caption={ROUTE_MAP_CAPTION}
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
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true), 'mt-6')}>
          이동 후 계속하기
        </Link>
      </ScreenBody>
    </>
  );
}

/** W07 · 지도 길안내 */
export default function GuideScreen() {
  const vm = useGuideViewModel();
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const { destinationLabel, stepIndex, steps } = vm.journey;
  const walking = useWalking(vm.step, `${vm.journey.start?.id ?? ''}|${destinationLabel}|${vm.journey.mode}|${stepIndex}`);

  if (!vm.canGuide || !vm.step) {
    return <RouteError journey={vm.journey} returnPath="/route" />;
  }

  const narrationAction = (
    <IconButton
      icon={narrationEnabled ? 'megaphone' : 'megaphone-off'}
      label={narrationEnabled ? '음성 안내 끄기' : '음성 안내 켜기'}
      aria-pressed={narrationEnabled}
      onClick={() => setNarrationEnabled((enabled) => !enabled)}
    />
  );
  const { step } = vm;
  if (step.kind === 'floor') {
    return <FloorChangeView vm={vm} narrationEnabled={narrationEnabled}
      narrationAction={narrationAction} />;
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
        title={`${destinationLabel}까지 · ${stepIndex + 1} / ${steps.length}`}
        backHref={vm.backHref}
        action={narrationAction}
      />
      <StationMap
        fill
        {...vm.mapLayers}
        floor={step.floor}
        stepPoint={vm.stepPoint}
        currentPoint={walking.point ? { point: walking.point, floor: step.floor } : undefined}
        walked={walking.walked}
        focus={vm.focus}
        focusInsets={{ top: 110, bottom: 48, left: 24, right: 24 }}
        showFloorControl={false}
        showZoomControl={false}
        recenterPlacement="none"
        overlay={
          <StepBar
            text={step.text}
            sub={step.sub}
            variant="floating"
            className="pointer-events-none absolute top-5 right-5 left-5 z-10 bg-blue-400/90"
          />
        }
      />
      <ScreenBody variant="panel" className="rounded-t-xl border-t border-line bg-surface pt-4">
        <OptionGroup label="이동 옵션" options={modeOptions(vm.journey, '/guide')}
          value={vm.journey.mode} />
        <p className="mt-2 text-note text-ink-sub" aria-live="polite">
          {walkingMessage}
        </p>
        {walking.direction && (
          <p className="text-note text-ink-sub">
            {`${walking.direction === 'east' ? '동광장' : '서광장'} 쪽으로 이동해요. 휴대폰 윗부분을 걷는 방향으로 향해 주세요.`}
          </p>
        )}
        {walking.direction && walking.headingSource === 'relative' && (
          <p className="text-note text-ink-sub">
            방향 기준을 출발할 때 휴대폰을 향한 쪽으로 잡았어요. 반대편으로 돌리면 경고해요.
          </p>
        )}
        {walking.direction && walking.headingSource === 'unavailable' && (
          <p className="text-note text-ink-sub">
            방향 센서 신호가 없어 반대 방향을 자동으로 확인할 수 없어요.
          </p>
        )}
        {walking.reverseWarning && (
          <p role="alert" className="mt-2 rounded-md bg-amber-100 px-3 py-2 text-note text-danger">
            반대 방향으로 걷는 것 같아요. 동광장·서광장 표지판과 이동 방향을 확인해 주세요.
          </p>
        )}
        {walking.status === 'walking' && walking.meters >= walking.total && (
          <p className="text-note text-ink-sub">예상 확인 지점에 왔어요. 시설과 표지판을 확인해 주세요.</p>
        )}
        <p className="text-note text-ink-sub">
          {step.kind === 'arrive' ? '마지막 확인 지점' : '다음 확인 지점'}
        </p>
        <h2 className="mt-2 text-title text-ink">
          {step.landmark ?? (step.kind === 'arrive' ? destinationLabel : '안내된 통로 끝')}
        </h2>
        {step.kind === 'arrive' ? (
          <p className="mt-2 text-note text-ink-sub">
            현장 표지판에서 {destinationLabel}를 확인해 주세요.
          </p>
        ) : (
          <>
            <p className="mt-2 text-note text-ink-sub">{step.detail}</p>
            <p className="text-note text-ink-sub">해당 지점에 도착한 뒤 눌러주세요.</p>
            <p className="text-note text-ink-sub">다음 구간이 화면 위쪽으로 정렬돼요.</p>
          </>
        )}
        <StepNarration text={step.detail} enabled={narrationEnabled} />
        <Link href={vm.next.href} className={cn(buttonClassNames('primary', true), 'mt-4')}>
          {step.kind === 'arrive' ? '도착했어요' : vm.next.label}
        </Link>
        <Link href={vm.backHref} className={cn(buttonClassNames('text', true), 'mt-1')}>
          {stepIndex === 0 ? '시작 위치 다시 확인' : '이전 지점으로'}
        </Link>
      </ScreenBody>
    </>
  );
}

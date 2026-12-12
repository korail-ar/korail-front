'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';

import AppBar from '@/components/AppBar/AppBar';
import Button from '@/components/Button/Button';
import GuideMapActions from '@/components/GuideMapActions/GuideMapActions';
import JourneyMap from '@/components/JourneyMap/JourneyMap';
import ScreenBody from '@/components/ScreenBody/ScreenBody';
import StepBar from '@/components/StepBar/StepBar';
import StepNarration from '@/components/StepNarration/StepNarration';
import { JOURNEY_KEYS } from '@/lib/station/data';
import getJourneyMapLayers from '@/lib/station/mapLayers';
import hasTicketOffice3DGuide from '@/lib/station/threeDRoute';
import useJourney from '@/lib/station/useJourney';

const VIDEO_SRC = '/route-ticketing-platform-11-12.mp4';
const STAGES = [
  { at: 0, end: 30, title: '매표소 앞에서 출발해요',
    detail: '맞이방 쪽 통로를 따라 직진해 주세요.',
    instruction: '왼쪽에 플라잉스콘이 보이면 아래 버튼을 눌러주세요',
    action: '플라잉스콘이 앞에 왔어요' },
  { at: 30, end: 60, title: '중앙 통로를 따라가요',
    detail: '기둥 사이 넓은 통로를 따라가세요.',
    instruction: '중앙 통로를 따라 직진한 뒤 아래 버튼을 눌러주세요',
    action: '중앙 통로에 왔어요' },
  { at: 60, end: 90, title: '식당가 쪽으로 이동해요',
    detail: '영상에 보이는 방향으로 이동해 주세요.',
    instruction: '식당가를 지나 타는 곳 표지판이 보이면 눌러주세요',
    action: '타는 곳 표지판이 보여요' },
  { at: 90, end: 105, title: '11·12번 타는 곳으로 이동해요',
    detail: '11·12번 방향 표지판을 따라가세요.',
    instruction: '11·12번 타는 곳 표지판을 따라 이동해 주세요',
    action: '11·12번 표지판 앞에 왔어요' },
  { at: 105, end: 122, title: '11·12번 타는 곳에 도착해요',
    detail: '현장 표지판에서 타는 곳 번호를 확인해 주세요.',
    instruction: '11·12번 타는 곳 번호를 현장에서 확인해 주세요',
    action: '안내 끝내기' },
] as const;

export default function ThreeDGuideScreen() {
  const journey = useJourney();
  const videoRef = useRef<HTMLVideoElement>(null);
  const activeStageRef = useRef(0);
  const stageDoneRef = useRef(false);
  const [started, setStarted] = useState(false);
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [stageIndex, setStageIndex] = useState(0);
  const [stageDone, setStageDone] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackError, setPlaybackError] = useState(false);
  const available = hasTicketOffice3DGuide(journey);
  const mapLayers = getJourneyMapLayers(journey);
  const stage = STAGES[stageIndex];
  const arrived = started && stageIndex === STAGES.length - 1;
  const stageProgress = stageDone ? 100 : Math.max(0, Math.min(100,
    ((currentTime - stage.at) / (stage.end - stage.at)) * 100));
  const backHref = journey.href('/route', {}, JOURNEY_KEYS);
  let description = '실제 눈높이의 3D 영상으로 경로를 확인해요';
  if (started) description = stage.instruction;

  const play = () => {
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    setPlaybackError(false);
    if (stageDoneRef.current) {
      stageDoneRef.current = false;
      setStageDone(false);
      video.currentTime = STAGES[activeStageRef.current].at;
    }
    video.play().catch(() => setPlaybackError(true));
  };

  const moveToStage = (index: number) => {
    const next = STAGES[index];
    const video = videoRef.current;
    if (!next || !video) return;
    video.pause();
    activeStageRef.current = index;
    stageDoneRef.current = false;
    setStageIndex(index);
    setStageDone(false);
    setCurrentTime(next.at);
    video.currentTime = next.at;
    setPlaybackError(false);
    video.play().catch(() => setPlaybackError(true));
  };

  const updateTime = (time: number) => {
    const currentStage = STAGES[activeStageRef.current];
    if (stageDoneRef.current) return;
    setCurrentTime(time);
    if (time < currentStage.end - 0.1) return;
    videoRef.current?.pause();
    stageDoneRef.current = true;
    setStageDone(true);
    setCurrentTime(currentStage.end);
  };

  let action = <Button fullWidth onClick={play}>안내 시작</Button>;
  if (started && !arrived) {
    action = <Button fullWidth icon="pin" onClick={() => moveToStage(stageIndex + 1)}>{stage.action}</Button>;
  } else if (arrived) {
    action = <Link href="/" className="flex min-h-13 items-center justify-center rounded-lg bg-brand text-[14px] font-bold text-white">안내 끝내기</Link>;
  }

  if (!available) {
    return (
      <>
        <AppBar title="3D 길안내" backHref={backHref} />
        <ScreenBody className="justify-center gap-4 text-center">
          <p className="text-body text-ink">이 경로의 3D 영상은 아직 준비되지 않았어요.</p>
          <Link href={backHref} className="text-brand-press underline">안내 방식 다시 선택</Link>
        </ScreenBody>
      </>
    );
  }

  return (
    <>
      <AppBar title={`${journey.destinationLabel}까지`} backHref={backHref}
        action={<span className="rounded-lg bg-brand px-2.5 py-1 text-[12px] font-bold text-white">3F</span>} />
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[#dce3eb]">
        {!started && <JourneyMap fill {...mapLayers} navigation={journey.route?.navigation}
          showFloorControl={false} className="absolute inset-0 size-full" />}
        <video ref={videoRef} src={VIDEO_SRC} playsInline muted preload="metadata"
          aria-label="매표소에서 11·12번 타는 곳까지의 3D 경로 영상"
          onTimeUpdate={(event) => updateTime(event.currentTarget.currentTime)}
          onEnded={() => {
            stageDoneRef.current = true;
            setStageDone(true);
          }}
          className={started ? 'h-full w-full object-cover' : 'pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0'} />
        {started && (
          arrived ? (
            <div role="status" className="pointer-events-none absolute top-2 right-3 left-3 z-10 flex items-center gap-3 rounded-lg border border-[#dce9e1] bg-white px-3 py-2 shadow-float">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#24a77b] text-white">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-[2.5]">
                  <path d="m5 12 4 4L19 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] font-bold text-ink">11·12번 타는 곳에 도착했어요</span>
                <span className="text-[11px] text-ink-sub">목적지에 도착했습니다</span>
              </span>
            </div>
          ) : (
            <StepBar text={stage.title} sub={stage.detail} variant="floating"
              className="pointer-events-none absolute top-5 right-16 left-5 z-10 bg-brand/90" />
          )
        )}
        {started && !arrived && (
          <GuideMapActions enabled={narrationEnabled}
            onToggle={() => setNarrationEnabled((enabled) => !enabled)} />
        )}
      </div>
      {!started ? (
        <ScreenBody variant="panel" className="relative z-10 shrink-0 gap-3 rounded-t-[22px] bg-surface pt-4 pb-5 shadow-[0_-4px_20px_rgba(0,0,0,0.12)]">
          <div className="rounded-xl border border-[#e7eaf0] bg-white px-4 py-3.5">
            <dl className="flex flex-col gap-3 text-[12px]">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="size-2.5 rounded-full bg-[#e9c500]" />
                <dt className="font-bold text-ink-sub">출발</dt>
                <dd className="font-bold text-ink">3층 매표소 앞</dd>
              </div>
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="size-2.5 rounded-full bg-[#ef4757]" />
                <dt className="font-bold text-ink-sub">도착</dt>
                <dd className="font-bold text-ink">{journey.destinationLabel}</dd>
              </div>
            </dl>
            <p className="mt-4 text-[17px] font-bold text-ink">약 2분
              <span className="ml-2 text-[11px] font-normal text-ink-sub">
                · 약 {Math.trunc(journey.route?.meters ?? 0)}m · 3층에서 이동
              </span>
            </p>
            <div className="mt-2.5 flex gap-2 text-[11px] text-ink-sub">
              <span className="rounded-md bg-[#f2f4f8] px-2 py-1">3D 길안내</span>
              <span className="rounded-md bg-[#f2f4f8] px-2 py-1">이동 경로</span>
            </div>
            <Button fullWidth onClick={play} className="mt-3">안내 시작</Button>
          </div>
        </ScreenBody>
      ) : (
      <ScreenBody variant="panel" className="relative z-10 shrink-0 gap-2.5 rounded-t-[24px] bg-surface pt-4 pb-[30px] shadow-[0_-4px_20px_rgba(0,0,0,0.12)]">
        <StepNarration text={stage.instruction} enabled={narrationEnabled && !arrived} />
        <div className="flex gap-1" aria-label="영상 단계 진행률">
          {STAGES.map((item, index) => {
            let fill = 0;
            if (index < stageIndex) fill = 100;
            else if (index === stageIndex) fill = arrived ? 50 : stageProgress;
            return (
              <div key={item.at} className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full bg-[#e3e8f0]">
                <div className={`h-full ${arrived && index === stageIndex ? 'bg-[#afc0fc]' : 'bg-brand'}`} style={{ width: `${fill}%` }} />
              </div>
            );
          })}
        </div>
        <p className="text-[13px] font-medium text-[#6b7280]">
          {`${stageIndex + 1} / ${STAGES.length} 단계 · 3층 · 일반 경로`}
        </p>
        <p className="text-[15px] font-bold leading-5 text-ink">{description}</p>
        {playbackError && <p role="alert" className="text-[12px] text-danger">영상을 재생하지 못했어요. 다시 시도해 주세요.</p>}
        {action}
        {started && (
          <div className="flex min-h-10 items-center justify-between">
          <button type="button" disabled={stageIndex === 0}
            onClick={() => moveToStage(stageIndex - 1)}
            className="self-start rounded-full bg-[#f7f8fa] px-3 py-2 text-[13px] font-bold text-ink disabled:text-[#cbd3df]">
            <span aria-hidden="true" className="mr-1">‹</span>이전 단계
          </button>
          </div>
        )}
      </ScreenBody>
      )}
    </>
  );
}

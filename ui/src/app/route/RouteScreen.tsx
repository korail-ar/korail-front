'use client';

import { useState } from 'react';
import Link from 'next/link';

import Button from '@/components/Button/Button';
import Icon from '@/components/Icon/Icon';
import RouteError from '@/components/RouteError/RouteError';
import { FLOOR_LABELS } from '@/lib/station/data';
import hasTicketOffice3DGuide from '@/lib/station/threeDRoute';
import useRouteViewModel from '@/view-models/useRouteViewModel';

type GuideType = '3d' | '2d';

/** 도착지 선택 뒤 안내 방식을 고르는 화면. */
export default function RouteScreen() {
  const vm = useRouteViewModel();
  const threeDAvailable = hasTicketOffice3DGuide(vm.journey);
  const [guideType, setGuideType] = useState<GuideType>(threeDAvailable ? '3d' : '2d');
  const selectedGuideType = threeDAvailable ? guideType : '2d';
  const { destination, destinationLabel, start, route, href } = vm.journey;

  if (!destination) return <RouteError journey={vm.journey} returnPath="/route" />;

  const options: { id: GuideType; title: string; detail: string; notes: string[] }[] = [
    {
      id: '3d',
      title: '3D 길안내',
      detail: '실제 눈높이 3D 화면을 보며 따라가기',
      notes: ['주변 장소를 입체적으로 확인', '방향을 보며 이동 경로 확인'],
    },
    {
      id: '2d',
      title: '2D 길안내',
      detail: '지도와 단계별 안내로 따라가요',
      notes: ['모든 경로 가능', '단계별로 이동 방향 확인'],
    },
  ];

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-surface px-4 pb-[max(18px,env(safe-area-inset-bottom))] text-ink">
      <header className="flex items-start gap-2 pt-7">
        <Link
          href={href('/search')}
          aria-label="도착지 선택으로 돌아가기"
          className="mt-3 flex size-9 shrink-0 items-center justify-center"
        >
          <Icon name="chev-left" size={24} />
        </Link>
        <div className="flex flex-1 flex-col gap-1 rounded-[16px] bg-surface p-3 shadow-float">
          <div className="flex min-h-7 items-center gap-2 text-[12px]">
            <span className="size-2.5 rounded-full bg-[#e9c500]" />
            <span className="font-bold text-ink-sub">출발</span>
            <strong className="min-w-0 flex-1 truncate">{start.name}</strong>
            <Icon name="qr" size={16} className="text-brand" />
          </div>
          <div className="flex min-h-7 items-center gap-2 text-[12px]">
            <span className="size-2.5 rounded-full bg-[#ef4757]" />
            <span className="font-bold text-ink-sub">도착</span>
            <strong className="min-w-0 flex-1 truncate">{destinationLabel}</strong>
          </div>
        </div>
      </header>

      <div className="mt-6 flex items-baseline gap-2">
        <h1 className="text-[20px] font-bold">약 {route?.minutes ?? '—'}분</h1>
        <p className="text-[12px] text-ink-sub">
          · 약 {route ? Math.trunc(route.meters) : '—'}m · {FLOOR_LABELS[start.floor ?? '3F']}에서 이동
        </p>
      </div>
      <h2 className="mt-3 text-[15px] font-bold">어떻게 안내받을까요?</h2>
      <div role="radiogroup" aria-label="길안내 방식" className="mt-3 flex flex-col gap-2">
        {options.map((option) => {
          const selected = selectedGuideType === option.id;
          let optionStyle = 'border-[#e7eaf0] bg-surface';
          if (selected) optionStyle = 'border-brand bg-[#f3f6ff]';
          if (option.id === '3d' && !threeDAvailable) {
            optionStyle =
              'cursor-not-allowed border-[#e7eaf0] bg-[#f2f3f5] text-ink-mute opacity-65';
          }
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={option.id === '3d' && !threeDAvailable}
              onClick={() => setGuideType(option.id)}
              className={`flex min-h-24 w-full items-center gap-3 rounded-[12px] border-2 p-2.5 text-left ${optionStyle}`}
            >
              <span
                aria-hidden="true"
                className={`relative flex size-17 shrink-0 items-center justify-center overflow-hidden rounded-[8px] ${option.id === '3d' ? 'bg-[#e8edf2]' : 'bg-[#eaf0f8]'}`}
              >
                {option.id === '3d' ? (
                  <span className="flex h-12 w-10 items-end justify-center border-x-4 border-t-4 border-[#bac4cc] bg-[#d7dfe5]">
                    <span className="h-9 w-1.5 bg-brand/60" />
                  </span>
                ) : (
                  <span className="relative h-12 w-9 rounded-[5px] bg-[#243c6a] p-1">
                    <span className="block h-2 w-4 rounded-sm bg-white/80" />
                    <span className="absolute right-1 bottom-1 h-2 w-2 rounded-full bg-brand" />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold">
                  {option.title}
                  {option.id === '3d' && !threeDAvailable && (
                    <span className="ml-2 text-[11px] font-medium">준비 중</span>
                  )}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-ink-sub">
                  {option.detail}
                </span>
                {option.notes.map((note) => (
                  <span key={note} className="block text-[10px] leading-4 text-ink-mute">
                    · {note}
                  </span>
                ))}
              </span>
              <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-brand bg-brand' : 'border-[#cbd3df]'}`}
              >
                {selected && <span className="size-1.5 rounded-full bg-white" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-auto pt-6">
        <Button fullWidth disabled={!vm.canGuide}
          onClick={selectedGuideType === '3d' ? vm.start3DGuide : vm.previewRoute}>
          다음
        </Button>
      </div>
    </main>
  );
}

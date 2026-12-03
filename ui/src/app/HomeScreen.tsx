'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';

import Button, { buttonClassNames } from '@/components/Button/Button';
import Icon from '@/components/Icon/Icon';
import StationMap from '@/components/StationMap/StationMap';
import useHomeViewModel from '@/view-models/useHomeViewModel';

import EntryLoading from './EntryLoading';

const FLOORS = ['all', '4F', '3F', '2F', '1F'] as const;
type Floor = (typeof FLOORS)[number];

export default function HomeScreen() {
  const vm = useHomeViewModel();
  const mapFrame = useRef<HTMLIFrameElement>(null);
  const [floor, setFloor] = useState<Floor>('3F');

  if (vm.phase !== 'done') return <EntryLoading phase={vm.phase} startName={vm.startName} />;

  const chooseFloor = (nextFloor: Floor) => {
    setFloor(nextFloor);
    mapFrame.current?.contentWindow?.postMessage({ type: 'korail:focus-floor', floor: nextFloor }, window.location.origin);
  };

  return (
    <main className="home-enter relative flex min-h-0 flex-1 flex-col bg-[#f8fafc]">
      <section className="relative h-[50%] min-h-[300px] shrink-0 overflow-hidden bg-surface" aria-label="대전역 층별 지도">
        {vm.view === '3d' ? (
          <iframe ref={mapFrame} src="/station-3d.html?embedded=1" title="대전역 3D 층별 지도"
            onLoad={() => chooseFloor(floor)} className="absolute inset-0 h-full w-full border-0" />
        ) : (
          <StationMap fill start={vm.startMarker} showFloorControl={false} showZoomControl={false} />
        )}
        {vm.view === '3d' && <div className="absolute top-4 right-4 z-10 flex flex-col gap-0.5 rounded-[14px] bg-surface p-1 shadow-[0_2px_8px_rgba(0,0,0,0.12)]" role="group" aria-label="층 선택">
          {FLOORS.map((item) => <button key={item} type="button" onClick={() => chooseFloor(item)}
            aria-pressed={floor === item}
            className="flex h-[34px] w-10 items-center justify-center rounded-[10px] text-[12px] font-bold text-ink aria-pressed:bg-ink aria-pressed:text-on-color">
            {item === 'all' ? '전체' : item}
          </button>)}
        </div>}
        <Button variant="secondary" onClick={vm.toggleView}
          className="absolute bottom-4 left-5 z-10 min-h-[52px] px-4">
          {vm.view === '3d' ? '2D 보기' : '3D 보기'}
        </Button>
        <Link href="/station-3d.html" aria-label="지도 크게 보기"
          className="absolute right-4 bottom-4 z-10 flex size-12 items-center justify-center rounded-full bg-surface text-ink shadow-[0_2px_8px_rgba(0,0,0,0.12)]">
          <span aria-hidden="true" className="text-[26px] leading-none">⛶</span>
        </Link>
      </section>
      <div className="min-h-0 flex-1" aria-hidden="true" />
      <section className="relative z-10 min-h-[300px] rounded-t-[24px] bg-surface px-5 pt-2.5 pb-[max(50px,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.12)]" aria-label="현위치 찾기">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dae3]" aria-hidden="true" />
        <h1 className="text-[20px] leading-[28px] font-bold text-ink">먼저 현위치를 찾을게요</h1>
        <p className="mt-2 text-[14px] leading-[21px] text-ink-sub">
          주변 간판을 카메라로 비추면 지금 어디 있는지 알려드려요. 그다음 목적지를 고를 수 있어요.
        </p>
        <Link href={vm.href('/camera')} className={`${buttonClassNames('primary', true)} mt-4`}>
          <Icon name="pin" size={20} /> 카메라로 현위치 찾기
        </Link>
      </section>
    </main>
  );
}

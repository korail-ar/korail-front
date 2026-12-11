'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';

import Button, { buttonClassNames } from '@/components/Button/Button';
import Icon from '@/components/Icon/Icon';
import StationMap from '@/components/StationMap/StationMap';
import useHomeViewModel from '@/view-models/useHomeViewModel';

const FLOORS = ['all', '4F', '3F', '2F', '1F'] as const;
type Floor = (typeof FLOORS)[number];

export default function HomeScreen() {
  const vm = useHomeViewModel();
  const mapFrame = useRef<HTMLIFrameElement>(null);
  const [floor, setFloor] = useState<Floor>('3F');
  const [mapExpanded, setMapExpanded] = useState(false);

  const chooseFloor = (nextFloor: Floor) => {
    setFloor(nextFloor);
    mapFrame.current?.contentWindow?.postMessage({ type: 'korail:focus-floor', floor: nextFloor }, window.location.origin);
  };

  return (
    <main className="home-enter relative flex min-h-0 flex-1 flex-col bg-surface">
      <section className={mapExpanded
        ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface'
        : 'relative min-h-0 flex-1 overflow-hidden bg-surface'} aria-label="대전역 층별 지도">
        {mapExpanded && (
          <div className="pointer-events-none absolute top-6 left-5 z-10">
            <h1 className="text-[20px] font-bold text-ink">대전역 길안내</h1>
            <p className="mt-6 rounded-full bg-ink px-3 py-2 text-[12px] font-bold text-on-color">한 손가락 이동 · 두 손가락 회전·확대</p>
          </div>
        )}
        {mapExpanded || vm.view === '3d' ? (
          <iframe ref={mapFrame} src="/last_map/대전역_3D.html?embedded=1&browse=1" title="대전역 3D 층별 지도"
            onLoad={() => chooseFloor(floor)} className="absolute inset-0 h-full w-full border-0" />
        ) : (
          <StationMap className="absolute inset-0" showEntireFloor useLatestPlan floor={floor === 'all' ? '3F' : floor}
            showFloorControl={false} showZoomControl={false} />
        )}
        <div className={`absolute right-4 z-10 flex flex-col gap-0.5 rounded-[14px] bg-surface p-1 shadow-[0_2px_8px_rgba(0,0,0,0.12)] ${mapExpanded ? 'top-28' : 'top-4'}`} role="group" aria-label="층 선택">
          {(mapExpanded || vm.view === '3d' ? FLOORS : FLOORS.slice(1)).map((item) => <button key={item} type="button" onClick={() => chooseFloor(item)}
            aria-pressed={floor === item || (vm.view === '2d' && floor === 'all' && item === '3F')}
            className="flex h-[34px] w-10 items-center justify-center rounded-[10px] text-[12px] font-bold text-ink aria-pressed:bg-ink aria-pressed:text-on-color">
            {item === 'all' ? '전체' : item}
          </button>)}
        </div>
        {mapExpanded && (
          <Link href={vm.href('/camera')}
            className={`${buttonClassNames('primary')} absolute right-5 bottom-[calc(48px+env(safe-area-inset-bottom))] left-5 z-10`}>
            <Icon name="pin" size={20} /> 카메라로 현위치 찾기
          </Link>
        )}
        {!mapExpanded && <Button variant="secondary" onClick={vm.toggleView}
          className="absolute bottom-4 left-5 z-10 min-h-[52px] px-4">
          {vm.view === '3d' ? '2D 보기' : '3D 보기'}
        </Button>}
        <button type="button" onClick={() => setMapExpanded((expanded) => !expanded)}
          aria-label={mapExpanded ? '큰 지도 닫기' : '지도 크게 보기'}
          className={`absolute right-4 ${mapExpanded ? 'bottom-[calc(120px+env(safe-area-inset-bottom))]' : 'bottom-4'} z-10 flex size-12 items-center justify-center rounded-full bg-surface text-ink shadow-[0_2px_8px_rgba(0,0,0,0.12)]`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-[2.5] [stroke-linecap:round] [stroke-linejoin:round]">
            {mapExpanded ? (
              <path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5" />
            ) : (
              <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />
            )}
          </svg>
        </button>
      </section>
      {!mapExpanded && <section className="relative z-10 shrink-0 rounded-t-[24px] bg-surface px-5 pt-2.5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.12)]" aria-label="현위치 찾기">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dae3]" aria-hidden="true" />
        <h1 className="text-[20px] leading-[28px] font-bold text-ink">먼저 현위치를 찾을게요</h1>
        <p className="mt-2 text-[14px] leading-[21px] text-ink-sub">
          주변 간판을 카메라로 비추면 지금 어디 있는지 알려드려요. 그다음 목적지를 고를 수 있어요.
        </p>
        <Link href={vm.href('/camera')} className={`${buttonClassNames('primary', true)} mt-4`}>
          <Icon name="pin" size={20} /> 카메라로 현위치 찾기
        </Link>
      </section>}
    </main>
  );
}

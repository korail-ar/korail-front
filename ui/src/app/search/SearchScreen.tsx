'use client';

import Link from 'next/link';

import Icon from '@/components/Icon/Icon';
import ResultItem from '@/components/ResultItem/ResultItem';
import PlatformScreen from '@/app/platform/PlatformScreen';
import { CATEGORY_INFO, STATION } from '@/lib/station/data';
import useSearchViewModel from '@/view-models/useSearchViewModel';

const POPULAR_NAMES = ['성심당 대전역점', '서광장·지하철 방향 (4번 출구)', '매표소'];
const DESTINATION_TABS = [
  { id: 'restroom', label: '화장실', icon: 'toilet' },
  { id: 'exit', label: '출구', icon: 'car' },
] as const;

export default function SearchScreen() {
  const vm = useSearchViewModel();
  if (vm.category === 'platform') return <PlatformScreen />;
  const popular = POPULAR_NAMES.flatMap((name) => {
    const place = STATION.places.find((item) => item.name === name && item.routeNodeId);
    return place ? [place] : [];
  });
  const results = vm.hasSearched ? vm.results : popular;

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-surface text-ink">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-8">
        <header className="flex min-w-0 items-start gap-2 pt-3">
          <Link
            href={vm.homeHref}
            aria-label="뒤로 가기"
            className="mt-1 flex size-9 shrink-0 items-center justify-center text-ink"
          >
            <Icon name="chev-left" size={24} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-[14px] bg-surface p-1.5 shadow-float">
            <Link
              href={vm.startHref}
              aria-label={`출발지 ${vm.startName} 바꾸기`}
              className="flex h-8 min-w-0 items-center gap-2 px-2 text-[13px]"
            >
              <span className="size-2.5 shrink-0 rounded-full bg-[#e9c500]" />
              <span className="font-bold text-ink-sub">출발</span>
              <span className="min-w-0 flex-1 truncate font-bold">{vm.startName}</span>
              <Icon name="qr" size={18} className="text-brand" />
            </Link>
            <label
              htmlFor="destination-search"
              className="flex h-10 min-w-0 items-center gap-2 rounded-[10px] border-2 border-brand px-2"
            >
              <span className="size-2.5 shrink-0 rounded-full bg-[#ef4757]" />
              <span className="text-[12px] font-bold text-ink-sub">도착</span>
              <input
                id="destination-search"
                aria-label="도착지 검색"
                value={vm.query}
                onChange={(event) => vm.changeQuery(event.target.value)}
                placeholder="도착지 입력"
                className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-mute"
              />
              {vm.query && (
                <button
                  type="button"
                  onClick={() => vm.changeQuery('')}
                  aria-label="검색어 지우기"
                  className="text-ink-mute"
                >
                  <Icon name="close" size={18} />
                </button>
              )}
            </label>
          </div>
        </header>

        <div role="group" aria-label="도착지 종류" className="mt-4 flex gap-2">
          {DESTINATION_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => vm.toggleCategory(item.id)}
              aria-pressed={vm.category === item.id}
              className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-[12px] bg-[#f2f4f8] px-2 text-[13px] font-bold aria-pressed:border aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-brand-press"
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </button>
          ))}
          <button type="button" onClick={() => vm.toggleCategory('platform')}
            className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-[12px] bg-[#f2f4f8] px-2 text-[13px] font-bold">
            <Icon name="train" size={18} />타는 곳
          </button>
        </div>
        <h1 className="mt-6 text-[14px] font-bold text-ink-sub">
          {vm.hasSearched ? '검색 결과' : '많이 찾는 도착지'}
        </h1>
        {!vm.hasSearched && (
          <p className="mt-1 text-[12px] text-ink-mute">대전역 이용객이 자주 가는 곳</p>
        )}
        <ul className="mt-2" aria-label="도착지 목록">
          {vm.platforms.map((platform) => (
            <li key={`platform-${platform.number}`}>
              <ResultItem
                icon="train"
                name={`${platform.number}번 타는 곳`}
                meta="3층 · 승강장 연결통로"
                onClick={() => vm.selectPlatform(platform.number, platform.placeId)}
              />
            </li>
          ))}
          {results.map((place) => (
            <li key={place.id}>
              <ResultItem
                icon={CATEGORY_INFO[place.category].icon}
                name={place.name}
                meta={vm.describe(place)}
                onClick={() => vm.selectPlace(place)}
              />
            </li>
          ))}
          {results.length === 0 && vm.platforms.length === 0 && (
            <li className="py-5 text-[14px] text-ink-sub">일치하는 장소가 없어요.</li>
          )}
        </ul>
      </div>
    </main>
  );
}

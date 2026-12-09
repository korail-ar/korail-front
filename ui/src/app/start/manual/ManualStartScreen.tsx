'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import Icon from '@/components/Icon/Icon';
import ResultItem from '@/components/ResultItem/ResultItem';
import { CATEGORY_INFO, FLOOR_LABELS, STATION } from '@/lib/station/data';
import { searchPlaces } from '@/lib/station/search';
import useJourney from '@/lib/station/useJourney';
import useStartViewModel from '@/view-models/useStartViewModel';

const CATEGORIES = [
  {
    label: '화장실',
    icon: 'toilet' as const,
    matches: (place: (typeof STATION.places)[number]) => place.category === 'restroom',
  },
  {
    label: '출구',
    icon: 'car' as const,
    matches: (place: (typeof STATION.places)[number]) => place.category === 'entrance',
  },
  {
    label: '타는 곳',
    icon: 'train' as const,
    matches: (place: (typeof STATION.places)[number]) => place.category === 'platform_access',
  },
];

export default function ManualStartScreen() {
  const router = useRouter();
  const { href, params, destinationLabel } = useJourney();
  const startVm = useStartViewModel();
  const recovering = params.get('next')?.startsWith('/guide') ?? false;
  const backHref =
    recovering || params.get('next') === '/camera'
      ? href('/camera', { next: recovering ? params.get('next') : null }, [
          'start',
          'to',
          'platform',
          'mode',
        ])
      : href('/search');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<number | null>(null);
  const places = STATION.places.filter((place) => Boolean(place.routeNodeId));
  let results = places.slice(0, 8);
  if (category !== null) results = places.filter(CATEGORIES[category].matches).slice(0, 15);
  if (query.trim()) results = searchPlaces(query, places).slice(0, 15);

  const chooseStart = (id: number) => {
    if (recovering) startVm.selectStart(`facility:${id}`);
    else router.push(href('/search', { start: `facility:${id}` }));
  };

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-surface text-ink">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-8">
        <header className="flex items-start gap-3 pt-7">
          <Link
            href={backHref}
            aria-label="이전 화면으로 돌아가기"
            className="mt-3 flex size-9 shrink-0 items-center justify-center text-ink"
          >
            <Icon name="chev-left" size={24} />
          </Link>
          <div className="flex flex-1 flex-col gap-1 rounded-[16px] bg-surface p-2 shadow-float">
            <label
              htmlFor="manual-start-search"
              className="flex h-11 items-center gap-2 rounded-[10px] border-2 border-brand px-3"
            >
              <span className="size-2.5 shrink-0 rounded-full bg-[#e9c500]" />
              <span className="text-[12px] font-bold text-ink-sub">출발</span>
              <input
                id="manual-start-search"
                aria-label="출발지 검색"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setCategory(null);
                }}
                placeholder="출발지를 골라 주세요"
                className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-ink-mute"
              />
              <Link
                href={href('/camera', { next: recovering ? params.get('next') : '/search' }, [
                  'start',
                  'to',
                  'platform',
                  'mode',
                ])}
                aria-label="카메라로 현위치 찾기"
                className="flex size-8 shrink-0 items-center justify-center text-brand"
              >
                <Icon name="qr" size={18} />
              </Link>
            </label>
            <div className="flex h-9 items-center gap-2 px-3 text-[13px] text-ink-mute">
              <span className="size-2.5 rounded-full bg-[#ef4757]" />
              <span className="font-bold">도착</span>
              <span>{recovering ? destinationLabel : '도착지 입력'}</span>
            </div>
          </div>
        </header>
        <p className="mt-4 rounded-[12px] bg-[#f2f4f8] px-4 py-3 text-[13px] leading-5 text-ink-sub">
          {recovering
            ? '지금 보이는 장소를 고르면 그 위치에서 목적지까지 다시 안내할게요.'
            : '간판이 안 보이면 아래에서 직접 골라 주세요. 카메라로 다시 찾으려면 화면 위의 카메라 버튼을 누르세요.'}
        </p>
        <h1 className="mt-5 text-[16px] font-bold">어디에 계신가요?</h1>
        <div role="group" aria-label="출발지 종류" className="mt-3 flex gap-2">
          {CATEGORIES.map((item, index) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setCategory(category === index ? null : index);
                setQuery('');
              }}
              aria-pressed={category === index}
              className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-[12px] bg-[#f2f4f8] px-2 text-[13px] font-bold aria-pressed:bg-brand-tint aria-pressed:text-brand-press"
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </button>
          ))}
        </div>
        <h2 className="mt-6 text-[14px] font-bold text-ink-sub">
          {query || category !== null ? '검색 결과' : '주변에 보이는 곳'}
        </h2>
        <ul className="mt-2" aria-label="출발지 목록">
          {results.map((place) => (
            <li key={place.id}>
              <ResultItem
                icon={CATEGORY_INFO[place.category].icon}
                name={place.name}
                meta={`${FLOOR_LABELS[place.floor]} · 출발 위치`}
                onClick={() => chooseStart(place.id)}
              />
            </li>
          ))}
          {results.length === 0 && (
            <li className="py-5 text-[14px] text-ink-sub">일치하는 장소가 없어요.</li>
          )}
        </ul>
      </div>
    </main>
  );
}

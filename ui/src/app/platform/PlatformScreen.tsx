'use client';

import Link from 'next/link';

import Icon from '@/components/Icon/Icon';
import { PLATFORMS } from '@/lib/station/data';
import usePlatformViewModel from '@/view-models/usePlatformViewModel';

const TABS = [
  { label: '화장실', icon: 'toilet' as const, category: 'restroom' },
  { label: '출구', icon: 'car' as const, category: 'exit' },
  { label: '타는 곳', icon: 'train' as const, category: null },
];

export default function PlatformScreen() {
  const vm = usePlatformViewModel();

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-surface text-ink">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-6">
        <header className="flex min-w-0 items-start gap-2 pt-3">
          <Link href={vm.backHref} aria-label="뒤로 가기"
            className="mt-1 flex size-9 shrink-0 items-center justify-center text-ink">
            <Icon name="chev-left" size={24} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-[14px] bg-surface p-1.5 shadow-float">
            <Link href={vm.startHref} aria-label={`출발지 ${vm.startName} 바꾸기`}
              className="flex h-8 min-w-0 items-center gap-2 px-2 text-[13px]">
              <span className="size-2.5 shrink-0 rounded-full bg-[#e9c500]" />
              <span className="font-bold text-ink-sub">출발</span>
              <span className="min-w-0 flex-1 truncate font-bold">{vm.startName}</span>
              <Icon name="qr" size={18} className="text-brand" />
            </Link>
            <div className="flex h-10 min-w-0 items-center gap-2 rounded-[10px] border-2 border-brand px-2 text-[13px]">
              <span className="size-2.5 shrink-0 rounded-full bg-[#ef4757]" />
              <span className="font-bold text-ink-sub">도착</span>
              <span className="min-w-0 flex-1 truncate font-bold text-ink-mute">
                {vm.platform ? `${vm.platform.number}번 타는 곳` : '타는 곳 번호 선택'}
              </span>
            </div>
          </div>
        </header>

        <nav aria-label="도착지 종류" className="mt-4 flex gap-2">
          {TABS.map((tab) => {
            const content = <><Icon name={tab.icon} size={18} />{tab.label}</>;
            const className = `flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-[12px] px-2 text-[13px] font-bold ${tab.category === null
              ? 'border border-brand bg-brand-tint text-brand-press'
              : 'bg-[#f2f4f8] text-ink-sub'}`;
            return tab.category === null
              ? <span key={tab.label} aria-current="page" className={className}>{content}</span>
              : <Link key={tab.label} href={vm.categoryHref(tab.category)} className={className}>{content}</Link>;
          })}
        </nav>

        <section aria-labelledby="platform-heading" className="mt-4 rounded-[16px] bg-[#f3f6fc] px-3 py-4">
          <h1 id="platform-heading" className="text-[16px] font-bold">승강장에 적힌 타는 곳 번호</h1>
          <p className="mt-1 text-[12px] leading-5 text-ink-sub">
            전광판이나 승차권에 표시된 번호를 선택해 주세요.
          </p>
          <div role="group" aria-label="타는 곳 번호" className="mt-3 grid grid-cols-6 gap-1.5">
            {PLATFORMS.map((item) => (
              <button key={item.number} type="button"
                aria-label={item.isInService ? `${item.number}번` : `${item.number}번 (미운행)`}
                aria-pressed={item.number === vm.selected}
                disabled={!item.isInService}
                onClick={() => vm.selectPlatform(item.number)}
                className="flex aspect-square min-w-0 items-center justify-center rounded-[8px] border border-[#dce4f5] bg-surface text-[14px] font-bold text-brand-press disabled:border-[#e8ecf3] disabled:bg-[#f8f9fc] disabled:text-[#b8bfcc] aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-color">
                {item.number}
              </button>
            ))}
          </div>
          {vm.outOfService.length > 0 && (
            <p className="mt-3 text-[11px] text-ink-mute">
              {`${vm.outOfService.join('·')}번은 현재 운행하지 않아 선택할 수 없어요.`}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

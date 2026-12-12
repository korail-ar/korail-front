'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import cn from '@/lib/cn';

interface FloorDropdownProps {
  floors: readonly string[];
  value: string;
  onChange: (floor: string) => void;
  intro?: boolean;
  accessible?: boolean;
  showBackdrop?: boolean;
  className?: string;
}

/** 안내 지도에서 층 목록을 아래로 펼쳐 볼 수 있는 선택기. */
export default function FloorDropdown({ floors, value, onChange, intro = false, accessible = false,
  showBackdrop = false,
  className }: FloorDropdownProps) {
  const [open, setOpen] = useState(intro);
  const introTimers = useRef<number[]>([]);

  const stopIntro = () => {
    introTimers.current.forEach(window.clearTimeout);
    introTimers.current = [];
  };

  useEffect(() => {
    if (!intro) return undefined;
    const closeDelay = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 850;
    introTimers.current = [
      window.setTimeout(() => setOpen(false), closeDelay),
    ];
    return stopIntro;
  }, [intro]);

  const label = (floor: string) => floor === 'all' ? '전체' : floor;

  return (
    <>
    {showBackdrop && open && typeof document !== 'undefined' && createPortal(
      <button type="button" aria-label="층 목록 닫기" onClick={() => setOpen(false)}
        className="fixed inset-0 mx-auto max-w-md cursor-default"
        style={{ zIndex: 1000, backgroundColor: 'rgba(0, 0, 0, 0.45)' }} />,
      document.body,
    )}
    <div className={cn('w-10 rounded-[10px] bg-surface p-0.5 shadow-float', className)}
      style={showBackdrop ? { zIndex: 1001 } : undefined}>
      <button type="button" aria-label={`층 선택, 현재 ${label(value)}`} aria-expanded={open}
        onClick={() => { stopIntro(); setOpen((shown) => !shown); }}
        className={cn('flex min-h-8 w-full flex-row items-center justify-center gap-1 rounded-[7px] text-[11px] font-bold text-on-color',
          accessible ? 'bg-route-accessible' : 'bg-brand')}>
        {label(value)}
        <svg aria-hidden="true" viewBox="0 0 12 12"
          className={cn('size-2.5 shrink-0 transition-transform', open && 'rotate-180')}>
          <path d="m2.5 4.5 3.5 3 3.5-3" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className={cn('floor-menu-panel', showBackdrop &&
        'absolute top-full right-0 w-full rounded-b-[10px] bg-surface shadow-float')}
        data-open={open} aria-hidden={!open}>
        <div role="group" aria-label="층 선택" className="flex flex-col pt-1">
          {floors.map((floor) => (
            <button key={floor} type="button" tabIndex={open ? 0 : -1} aria-pressed={floor === value}
              onClick={() => { stopIntro(); onChange(floor); setOpen(false); }}
              className={cn('flex min-h-6 w-full items-center justify-center rounded-[7px] text-[10px] font-bold text-ink aria-pressed:text-on-color',
                accessible ? 'aria-pressed:bg-route-accessible' : 'aria-pressed:bg-brand')}>
              {label(floor)}
            </button>
          ))}
          <button type="button" tabIndex={open ? 0 : -1} aria-label="층 목록 접기"
            onClick={() => { stopIntro(); setOpen(false); }}
            className="flex h-4 w-full items-center justify-center text-[12px] text-ink-sub">⌃</button>
        </div>
      </div>
    </div>
    </>
  );
}

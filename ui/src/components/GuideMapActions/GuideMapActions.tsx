'use client';

import Link from 'next/link';

import cn from '@/lib/cn';

interface GuideMapActionsProps {
  enabled: boolean;
  onToggle: () => void;
  cameraHref?: string;
}

export default function GuideMapActions({ enabled, onToggle, cameraHref }: GuideMapActionsProps) {
  const cameraContent = (
    <>
      <span className="flex size-7 items-center justify-center rounded-full bg-[#5d77ff] text-white">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-2">
          <path d="M4 8h3l1.5-2h7L17 8h3v10H4z" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3" />
        </svg>
      </span>
      현위치 다시 찾기
    </>
  );
  const cameraClass = 'flex min-h-11 items-center gap-2 rounded-full border-2 border-[#5d77ff] bg-white px-3 text-[13px] font-bold text-ink shadow-float focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

  return (
    <div className="absolute inset-x-4 bottom-4 z-20 flex items-center justify-between gap-3">
      <button type="button" aria-label={enabled ? '소리 끄기' : '소리 켜기'}
        aria-pressed={enabled} onClick={onToggle}
        className={cn('flex size-11 shrink-0 items-center justify-center rounded-full border-[6px] border-white shadow-float ring-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          enabled ? 'bg-[#5d77ff] text-white ring-[#5d77ff]' : 'bg-[#aeb4bd] text-white ring-[#aeb4bd]')}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2">
          <path d="M4 9h4l5-4v14l-5-4H4z" strokeLinejoin="round" />
          {enabled ? (
            <><path d="M16 9a4 4 0 0 1 0 6" strokeLinecap="round" />
              <path d="M18.5 6.5a8 8 0 0 1 0 11" strokeLinecap="round" /></>
          ) : <path d="M17 9l4 6m0-6-4 6" strokeLinecap="round" />}
        </svg>
      </button>
      {cameraHref ? (
        <Link href={cameraHref} className={cameraClass}>{cameraContent}</Link>
      ) : (
        <button type="button" disabled aria-label="현위치 다시 찾기 (사용 불가)"
          className={cn(cameraClass, 'cursor-not-allowed')}>
          {cameraContent}
        </button>
      )}
    </div>
  );
}

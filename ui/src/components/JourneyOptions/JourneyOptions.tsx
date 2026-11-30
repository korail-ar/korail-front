import Link from 'next/link';

import cn from '@/lib/cn';

export interface JourneyOption {
  id: string;
  label: string;
  href: string;
}

interface OptionGroupProps {
  /** 화면 읽기 프로그램에 읽히는 묶음 이름 */
  label: string;
  options: readonly JourneyOption[];
  value: string;
  className?: string;
}

/**
 * 임시 선택 버튼(최종 Figma 디자인 전). 상태는 주소(useJourney)가 갖고, 이 컴포넌트는 링크만 그린다.
 * 바꾸면 해당 주소로 이동하고 경로를 다시 찾는다.
 */
export default function OptionGroup({ label, options, value, className }: OptionGroupProps) {
  return (
    <nav aria-label={label} className={cn('flex gap-1 rounded-full bg-surface-sunken p-1', className)}>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Link
            key={option.id}
            href={option.href}
            replace
            scroll={false}
            aria-current={selected ? 'true' : undefined}
            className={cn(
              'flex-1 rounded-full px-3 py-1.5 text-center text-note whitespace-nowrap',
              selected ? 'bg-surface text-brand-press shadow-float' : 'text-ink-sub',
            )}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}

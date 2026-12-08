import Link from 'next/link';

import cn from '@/lib/cn';

export interface JourneyOption {
  id: string;
  label: string;
  description?: string;
  href: string;
}

interface OptionGroupProps {
  /** 화면 읽기 프로그램에 읽히는 묶음 이름 */
  label: string;
  options: readonly JourneyOption[];
  value: string;
  className?: string;
}

/** 상태는 주소(useJourney)가 갖고, 바꾸면 해당 주소에서 경로를 다시 찾는다. */
export default function OptionGroup({ label, options, value, className }: OptionGroupProps) {
  return (
    <nav aria-label={label} className={cn('flex gap-1 rounded-xl bg-[#f1f4f9] p-1', className)}>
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
              'flex min-w-0 flex-1 flex-col items-center rounded-[9px] px-2 py-2 text-center whitespace-nowrap',
              selected && 'bg-surface shadow-float',
              selected && (option.id === 'accessible' ? 'text-[#489d72]' : 'text-brand-press'),
              !selected && 'text-ink-mute',
            )}
          >
            <span className="text-[14px] font-bold">{option.label}</span>
            {option.description && <span className="text-[11px] font-medium text-ink-sub">{option.description}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

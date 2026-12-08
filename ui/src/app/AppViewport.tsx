'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** 모바일 키보드가 열린 동안에도 앱 높이를 실제로 보이는 화면에 맞춘다. */
export default function AppViewport({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const immersive = pathname === '/' || pathname === '/camera';
  const admin = pathname.startsWith('/admin/recognition');
  useEffect(() => {
    const viewport = window.visualViewport;
    const updateHeight = () => {
      const height = viewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty('--app-viewport-height', `${height}px`);
    };

    updateHeight();
    viewport?.addEventListener('resize', updateHeight);
    window.addEventListener('resize', updateHeight);
    return () => {
      viewport?.removeEventListener('resize', updateHeight);
      window.removeEventListener('resize', updateHeight);
      document.documentElement.style.removeProperty('--app-viewport-height');
    };
  }, []);

  return (
    <div className={`mx-auto flex h-[var(--app-viewport-height,100dvh)] w-full ${admin ? 'max-w-none' : 'max-w-md'} flex-col overflow-hidden pt-[env(safe-area-inset-top)] ${immersive ? 'bg-surface pb-0' : 'bg-bg pb-[env(safe-area-inset-bottom)]'}`}>
      {children}
    </div>
  );
}

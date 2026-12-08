import Link from 'next/link';

import { buttonClassNames } from '@/components/Button/Button';

interface CameraPreviewProps {
  state: 'success' | 'failure';
}

/** 카메라 권한 없이 결과 화면을 확인하기 위한 개발 전용 미리보기. */
export default function CameraPreview({ state }: CameraPreviewProps) {
  const success = state === 'success';

  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[#414d5d] to-[#202b3a] text-white" aria-label="현위치 찾기 미리보기">
      <div className="pointer-events-none absolute inset-0 bg-black/10" aria-hidden="true" />
      <header className="relative z-10 flex items-center gap-3 px-5 pt-5">
        <Link href="/" aria-label="카메라 닫기" className="flex size-10 items-center justify-center rounded-xl bg-[#263444] text-[26px] leading-none text-white">
          ×
        </Link>
        <h1 className="text-[16px] font-bold">현위치 찾기</h1>
      </header>
      <div className="pointer-events-none absolute inset-x-9 top-[20%] h-[43%]" aria-hidden="true">
        <span className="absolute top-0 left-0 h-7 w-7 border-t-[3px] border-l-[3px] border-white" />
        <span className="absolute top-0 right-0 h-7 w-7 border-t-[3px] border-r-[3px] border-white" />
        <span className="absolute bottom-0 left-0 h-7 w-7 border-b-[3px] border-l-[3px] border-white" />
        <span className="absolute right-0 bottom-0 h-7 w-7 border-r-[3px] border-b-[3px] border-white" />
        <span className={`absolute top-[27%] left-1/2 -translate-x-1/2 rounded-md px-2.5 py-1 text-[12px] font-bold whitespace-nowrap ${success ? 'bg-[#15945f]' : 'bg-[#eea518]'}`}>
          {success ? '✓ 위치 확인 완료' : '간판을 찾지 못했어요'}
        </span>
        {success && <span className="absolute top-[39%] left-1/2 h-[72px] w-[235px] -translate-x-1/2 rounded-[10px] border-[3px] border-[#16a063] bg-[#16a063]/15" />}
      </div>
      <section className="relative z-10 mt-auto rounded-t-[24px] bg-surface px-5 pt-2.5 pb-[max(30px,env(safe-area-inset-bottom))] text-ink shadow-[0_-4px_20px_rgba(0,0,0,0.12)]" aria-label={success ? '현위치 확인 성공' : '현위치 확인 실패'}>
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#d5dae3]" aria-hidden="true" />
        {success ? (
          <>
            <div className="rounded-[14px] bg-[#fff8db] px-4 py-3">
              <p className="text-[12px] font-bold text-[#8a6d00]">현위치</p>
              <p className="mt-1 text-[16px] font-bold">3층 대전역 대합실</p>
            </div>
            <p className="mt-3 text-[14px] text-ink-sub">현위치를 확인했어요. 이제 목적지를 골라 주세요.</p>
            <Link href="/search?start=concourse" className={`${buttonClassNames('primary', true)} mt-4`}>목적지 고르기</Link>
          </>
        ) : (
          <>
            <h2 className="text-[20px] font-bold">간판을 찾지 못했어요</h2>
            <p className="mt-2 text-[14px] leading-[21px] text-ink-sub">주변 간판이 화면 중앙에 보이도록 다시 비춰 주세요.</p>
            <Link href="/start/manual" className={`${buttonClassNames('primary', true)} mt-4`}>출발지 직접 고르기</Link>
            <Link href="/camera" className="mt-3 flex min-h-11 items-center justify-center text-[14px] font-bold text-brand-press">다시 비춰볼게요</Link>
          </>
        )}
        <nav className="mt-5 flex items-center justify-center gap-4 border-t border-line pt-3 text-[12px] text-ink-sub" aria-label="결과 화면 전환">
          <Link href="/camera?preview=success" aria-current={success ? 'page' : undefined}>성공 미리보기</Link>
          <Link href="/camera?preview=failure" aria-current={!success ? 'page' : undefined}>실패 미리보기</Link>
        </nav>
      </section>
    </main>
  );
}

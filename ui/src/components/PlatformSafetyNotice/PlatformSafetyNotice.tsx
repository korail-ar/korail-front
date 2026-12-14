/** 승강장 도착 화면의 현장 안전 안내. */
export default function PlatformSafetyNotice() {
  return (
    <aside role="note" aria-label="열차 주의"
      className="pointer-events-none absolute right-4 bottom-4 left-4 z-10 rounded-[16px] border-2 border-[#ffbd58] bg-[#fff6e8] px-4 py-3 text-[#985010] shadow-float">
      <p className="text-[15px] font-bold">⚠ 열차 주의</p>
      <p className="mt-1 text-[13px] leading-5">
        열차가 들어오고 나갈 때는 노란 안전선 뒤에서 기다려 주세요. 타고 내릴 때 열차와 승강장 사이 틈을 조심하세요.
      </p>
    </aside>
  );
}

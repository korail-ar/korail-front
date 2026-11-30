/**
 * 경로가 끊긴 것으로 확인된 시설(place id). 그래프를 고치면 이 목록에서 빼고 테스트가 다시 막는다.
 * 4층 남측 경로는 승인된 노드 좌표 보정으로 복구되었다.
 */
const UNREACHABLE_PLACE_IDS: ReadonlySet<number> = new Set();

export default UNREACHABLE_PLACE_IDS;

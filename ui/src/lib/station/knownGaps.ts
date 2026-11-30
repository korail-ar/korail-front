/**
 * 경로가 끊긴 것으로 확인된 시설(place id). 그래프를 고치면 이 목록에서 빼고 테스트가 다시 막는다.
 * 4층 남측: 4F_SK_N013·N018이 계단(3·4층) 도형 안에 있어 연결 간선 2개가 비활성(보정안 승인 대기).
 */
const UNREACHABLE_PLACE_IDS: ReadonlySet<number> = new Set([4009, 4010, 4011]);

export default UNREACHABLE_PLACE_IDS;

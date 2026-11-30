# 대전역 내비게이션 아키텍처

## 기준 데이터

- **보행 그래프:** `src/data/navigation/source/daejeon-skeleton-final-candidate.json`(사용자 수정 Skeleton, 1~4층 Node 165 · Edge 167). 단일 기준이며 좌표·간선을 자동으로 고치지 않는다.
- **평면도:** `public/station-skeleton/<층>/original.svg`(2026-11-29 개정). 좌표는 층별 SVG viewBox 단위이고, `FLOOR_PLANS.offset`을 더하면 3층 격자와 겹친다.
- **기존 데이터:** `src/data/navigation/legacy/`(기존 graph·local-links·spatial·facilities·station3f). 비교·복구용이며 경로탐색은 읽지 않는다.

## 흐름

```mermaid
flowchart LR
  A[사용자 Skeleton JSON] --> C[import-skeleton-candidate.py]
  B[original.svg] --> D[build-spatial-data.py] --> C
  C --> E[graph.generated.json · facilities.generated.json · station3f.generated.json]
  E --> F[navigation.ts Dijkstra SHORTEST/SIMPLE]
  F --> G[instructions.ts 안내 단계]
  F --> H[floorCoordinates.ts]
  H --> I[2D StationMap]
  H --> J[3D StationMap3D]
```

`npm run build:navigation`은 평면도 도형을 추출한 뒤 사용자 JSON을 변환한다. 변환기는 다음만 한다.

1. 간선 분류: 막다른 끝이 시설 도형 안·경계·1m 이내 정면에 있으면 `ACCESS`(대상 시설 기록), 나머지는 `SKELETON`.
2. 공간 검증: `ACCESS`는 자기 대상 시설에만 들어갈 수 있고, 다른 장애물·외곽 밖을 지나면 충돌로 보고하고 탐색에서 뺀다. 기준은 완화하지 않는다.
3. 층간 연결: 탑승점 노드 일치 → 기존 간선 위면 분할 → 보행 영역 안 직선 접근(≤15.7m, 여유 0.3m)이 확인되면 `_LINK_` 접근 간선을 만들고 ESTIMATED → 아니면 UNVERIFIED·비활성.
4. 시설 매핑: 사용자 출입 노드(공용 입구 `SHARED_ENTRANCE` 포함)와 층간 접근 노드만 쓴다. 확인할 수 없으면 `unmappedFacilities`로 보고한다.

`navigation.ts`는 같은 층 이동에 사용자 Skeleton 간선만 쓴다. 기존 floor·local·visibility 간선을 읽지 않고, 길을 찾지 못해도 기존 그래프로 돌아가지 않는다. 후처리는 같은 직선 위의 점만 지우며 사선 지름길을 만들지 않는다. `SIMPLE`은 최단 대비 10% 이내에서만 선택하고, 접근성 모드는 승강기 층간 연결만 쓴다.

`/navigation-debug`(개발 환경 전용)는 신규 그래프만 기본으로 보여 준다. 충돌·여유 폭·추가한 추정 접근·층간 연결·공용 입구·미매핑 시설을 색으로 구분하고, 2D/3D 경로 형상 일치와 기존 간선 재사용 수를 표시한다. 기존 그래프는 '기존 그래프 비교'를 켤 때만 구 지도 좌표로 따로 보여 준다.

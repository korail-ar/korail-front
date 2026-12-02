# 대전역 카메라 OCR 시설 확인 — 연결 방법

간판 글자 OCR → 대전역 시설명·별칭 매칭 → 사용자가 "이 시설 앞"이라고 확인 → `NEAR_FACILITY` 결과.
좌표는 만들지 않는다. 사진 속 간판 위치 ≠ 촬영자 위치. `routeNodeId`가 모두 `null`이라 길안내는 아직 시작할 수 없다.

## 실행

```bash
node --version            # 18 이상 (외부 패키지 없음)
node server/server.mjs    # http://127.0.0.1:8787  (화면 + CLOVA 프록시)
node --test tests/*.test.mjs          # 매칭 17 · CLOVA 프록시 12 · Cloud Function 6 · 키 설정 페이지 2
python3 tests/e2e/run_e2e.py          # 화면 34개 (Playwright + Chrome 필요)
node build.mjs            # dist/index.html: 정적 배포용 단일 파일 (CLOVA 프록시 없음)
```

휴대폰 카메라는 HTTPS(또는 localhost)에서만 켜진다. 폰 테스트는 HTTPS 서버에 배포해야 한다.

## 파일

| 파일 | 역할 |
|---|---|
| `src/facilities.json` | 37개 시설 (2026-11-22 평면도 기준, 원본 ID·이름 그대로, 좌표 없음, routeNodeId null) |
| `src/matcher.js` | 시설 매칭. OCR과 무관. 브라우저(`CamMatcher`)·Node(`require`) 공용 |
| `src/ocr-engines.js` | OCR 엔진. 공통 결과 `{ text, engine, confidence }` |
| `src/app.js` | 화면 흐름, 프레임 선별, 취소·재시작 시 늦은 결과 무시 |
| `server/clova-adapter.mjs` | CLOVA General OCR 호출, 검사·제한·오류 분류 |
| `server/server.mjs` | 정적 파일 + `/api/ocr/status` + `/api/ocr/clova` |

## CLOVA 연결 (키 발급 후)

1. NAVER Cloud 콘솔 → CLOVA OCR → Domain에서 General 도메인을 만들고 API Gateway를 연동해 **Invoke URL**과 **Secret Key**를 받는다.
2. 서버 환경변수로만 넣는다. HTML·JS·브라우저 입력·localStorage에 넣지 않는다.

```bash
export CLOVA_OCR_INVOKE_URL='https://….apigw.ntruss.com/custom/v1/…/general'
export CLOVA_OCR_SECRET='…'
export CLOVA_RATE_PER_MINUTE=6      # IP별 분당 (기본 6)
export CLOVA_DAILY_LIMIT=100        # 서버 전체 하루 (기본 100)
node server/server.mjs
```

3. 화면 `설정·테스트` → `NAVER CLOVA OCR (서버 경유)` 선택. 상태에 "서버 설정됨 · 분당 n회 · 하루 n회"가 보이면 연결된 것.

공개 주소(`HOST=0.0.0.0` 등)에서 CLOVA를 켜려면 `ALLOWED_ORIGINS`(쉼표 구분)와 `CLOVA_DAILY_LIMIT`을 **직접** 지정해야 서버가 시작된다. 리버스 프록시 뒤라면 `TRUST_PROXY=1`.
호출 제한은 프로세스 메모리 기준이라 재시작하면 초기화된다. 여러 인스턴스·서버리스로 운영하면 공유 저장소(Redis 등)로 옮겨야 한다.

### 프록시 요청/응답

`POST /api/ocr/clova` `{ "image": "<base64>", "format": "jpg" | "jpeg" | "png" }`
→ CLOVA에 `{ version:"V2", requestId, timestamp, lang:"ko", images:[{format,name,data}] }` + 헤더 `X-OCR-SECRET`
→ 성공: `{ ok:true, engine:"clova", text, confidence, fieldCount }` (fields의 `inferText`를 `lineBreak` 기준으로 줄바꿈)

| HTTP | error | 의미 |
|---|---|---|
| 503 | NOT_CONFIGURED | Invoke URL·Secret 미설정 |
| 502 | AUTH_FAILED / BAD_INVOKE_URL | CLOVA 401·0002 / 0001 |
| 429 | UPSTREAM_QUOTA | CLOVA 0023 (호출 한도) |
| 429 | UPSTREAM_RATE_LIMIT | CLOVA 0025 또는 HTTP 429 |
| 429 | LOCAL_RATE_LIMIT / LOCAL_DAILY_LIMIT | 이 프록시의 분당·하루 제한 (`retryAfterSec`) |
| 504 | TIMEOUT | `CLOVA_TIMEOUT_MS` 초과 (기본 15초) |
| 413 / 415 / 400 | TOO_LARGE / UNSUPPORTED_FORMAT·FORMAT_MISMATCH / BAD_IMAGE | 크기(기본 4MB)·형식·파일 시그니처 검사 |
| 403 | ORIGIN_NOT_ALLOWED | `ALLOWED_ORIGINS` 밖 |

## 매칭 규칙 (`CamMatcher.match(text, data, { floors })`)

- 공백·특수문자·대소문자 정규화. 이름, `·`로 나뉜 이름 일부(3글자 이상), 별칭 사용.
- 한글은 자모 단위 유사도로 비교해 일부 오인식 허용 (기준 0.8). 오인식 허용은 한글 3자↑ 또는 영문 5자↑ 검색어만.
- 숫자만·한 글자는 무시 ("39" → 결과 없음). 2~3자 영문(WC)은 한 줄 전체가 그 단어일 때만.
- 기준 미달이면 `NO_MATCH`. 가장 비슷한 곳을 억지로 고르지 않음.
- 같은 별칭 시설(스토리웨이 2곳, 화장실 7곳)은 ID를 합치지 않고 모두 `candidates`로 반환.
- `floors`는 사용자가 고른 층일 때만 넣는다. 선택한 층에 없으면 `NO_MATCH_ON_FLOOR` + `hiddenByFloor`.
- 결과 화면의 근거는 "이름 일치 / 별칭 일치 / 비슷한 글자"로 표시하고 %로 보여주지 않는다. OCR 신뢰도는 "위치 정확도 아님"으로 따로 표기.

`confirmNearFacility(candidate, data, meta)` → `{ kind:"NEAR_FACILITY", facilityId, floor, routeNodeId:null, routeReady:false, confirmedByUser:true, … }`. 사용자가 확인한 뒤에만 만든다.

## 남은 일

- **보행 노드:** 시설 앞 보행 노드를 검증해 `routeNodeId`를 채워야 `routeReady`가 true가 되고 길안내를 연결할 수 있다.
- **시설 데이터:** 매장명·층·영업 여부를 현행으로 확인해야 한다. 2026-11-22 평면도 기준이다.
- **실제 API 검증:**
  - CLOVA: 실제 키로 호출하고 한국어 간판 정확도를 측정해야 한다. 지금까지는 가짜 CLOVA 서버로 계약만 검증했다.
  - Google Vision: 실제 키로 정확도를 확인해야 한다. 지금까지는 가짜 키로 실제 Google 응답(CORS 통과, "API key not valid")만 확인했다. 정상 인식은 모의 응답으로 검증했다.
- **Vision 키 보관:** Vision 키는 테스트 편의상 브라우저에 저장한다. 실서비스에서는 CLOVA처럼 서버 경유로 바꾸는 것을 권장한다.

# 인식 데이터 수집 및 관리

관리 화면: `/admin/recognition`. 서버 환경변수 `RECOGNITION_ADMIN_PASSWORD`에 16자 이상 암호를 설정해야 로그인할 수 있다. 로그인 세션은 HttpOnly 쿠키이며 8시간 뒤 만료된다. 수집 이미지와 검수 API는 이 세션 없이는 접근할 수 없다.

개발 환경의 신규 자료는 `ui/.local/recognition/records`와 `ui/.local/recognition/images`에 저장된다. 이 경로는 Git에서 제외된다. Vercel 배포에서는 Supabase Storage에 **비공개** `recognition-private` 버킷을 만들고, Vercel의 `dev` Preview 환경에 프로젝트 URL을 `SUPABASE_URL`(또는 `NEXT_PUBLIC_SUPABASE_URL`)로, 비밀 키를 `SUPABASE_SECRET_KEY`(또는 `SUPABASE_SERVICE_ROLE_KEY`)로 설정한 뒤 재배포한다. 비밀 키는 서버에서만 사용하며 `NEXT_PUBLIC_` 변수나 Git에 넣지 않는다. 공개용 키는 이 저장 기능에 필요하지 않다. 마스킹된 이미지는 WebP로 `images/`, 기록은 JSON으로 `records/`에 비공개 보관하고 관리자 API를 통해서만 읽는다. 다른 서버의 영구 파일 저장소를 쓰는 경우에만 `RECOGNITION_STORAGE_DIR`를 사용할 수 있다.

기존 42건 OCR 캐시와 106건 이미지 특징점 인덱스는 읽기 전용으로 화면에 표시한다. 전체 기존 이미지의 시설 위치는 미검증이므로 모두 미분류이다. 기존 사진 확대는 원본 ZIP이 서버에서 접근 가능한 경우에만 지원하며, 기본 경로는 저장소 최상위의 `daejeon_selected_frames.zip`이다. 다른 위치에서는 `RECOGNITION_LEGACY_ZIP`을 지정한다. 기존 자료의 촬영 시각·실제 인식 정확도는 없으며, 파일 갱신 시각을 수집 시각으로 해석하지 않는다.

카메라를 사용하면 OCR 호출 프레임과 ORB 워커 프레임을 각각의 성공·실패 결과와 함께 별도 API로 전송한다. 별도 동의 체크박스는 없으며 카메라 화면에 자동 저장 안내를 표시한다. ORB는 30초마다 최대 한 프레임을 선별한다. 길안내와 인식 결과는 이 업로드를 기다리지 않는다. 시설 선택 시 수집 건에 사용자 확인 ID를 연결한다. 관리자는 이후 재지정·승인·제외할 수 있다. 승인이 곧 운영 매처나 경로 데이터의 변경을 뜻하지 않는다.

서버는 OCR 단어 영역 밖을 검게 가리고 전화번호·이메일로 보이는 단어 영역을 제외한다. OCR 단어 영역이 없는 실패 프레임과 ORB 프레임은 16×16 회색조로 축소한 뒤 확대해 미리보기만 저장한다. 이미지가 손상됐거나 안전하게 처리할 수 없으면 메타데이터만 남긴다. 얼굴·개인정보 자동 검출을 완전히 보장할 수 없으므로 원본 프레임은 보존하지 않는다. 운영 수집 전 개인정보 검토가 필요하다.

OCR·ORB 간 중복 검사는 신규 이미지의 지각 해시를 사용한다. 유사 프레임은 이미지 파일 하나를 공유하고 각 엔진의 인식 결과는 별도 기록한다. 관리자 화면은 15초마다 신규 기록을 갱신한다. 검수 전 데이터는 자동 학습이나 인식 보정에 사용하지 않는다. OCR 응답 시간과 위치 정확도는 이 화면에서 산출하지 않는다.

Supabase 연결 후에는 카메라에서 촬영한 뒤 화면의 저장 결과를 확인한다. 관리자 화면에서 같은 기록과 마스킹된 이미지를 확인하고, 재배포 후에도 남아 있는지 확인한다. 연결 전 배포에서는 수집 API가 503을 반환한다.
# Verification on 2026-12-09

- Android Pixel 8 emulator virtual camera: consented ORB failure (`NEEDS_OCR`) produced a private pixelated image record. The admin API and page returned that record and image. The same record and image remained accessible after restarting the local server with the same storage directory.
- API smoke test: an OCR and ORB result referencing the same image shared one stored file; an unauthenticated image request returned 401; an admin reassignment was reflected in the record.
- The deployment had no persistent store and returned 503 before the Supabase integration. Storage read/write is covered by a mocked persistence test; an actual Preview deployment write, admin read, and redeploy persistence check remain required after connecting the store.
- No physical Android device or configured CLOVA endpoint was available for a complete live OCR capture test. The emulator measurement observed collection requests but did not capture reliable before/after worker timing samples, so recognition speed impact and the one-second goal remain unverified.

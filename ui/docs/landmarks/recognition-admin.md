# 인식 데이터 수집 및 관리

관리 화면: `/admin/recognition`. 서버 환경변수 `RECOGNITION_ADMIN_PASSWORD`에 16자 이상 암호를 설정해야 로그인할 수 있다. 로그인 세션은 HttpOnly 쿠키이며 8시간 뒤 만료된다. 수집 이미지와 검수 API는 이 세션 없이는 접근할 수 없다.

개발 환경의 신규 자료는 `ui/.local/recognition/records`와 `ui/.local/recognition/images`에 저장된다. 이 경로는 Git에서 제외된다. 운영 환경에서는 `RECOGNITION_STORAGE_DIR`로 **지속되고 쓰기 가능한 비공개 디렉터리**를 지정해야 수집 API가 활성화된다. 서버리스의 임시 파일 시스템은 지속 저장소로 사용할 수 없다. DB나 유료 이미지 서비스를 자동으로 연결하지 않는다.

기존 42건 OCR 캐시와 106건 이미지 특징점 인덱스는 읽기 전용으로 화면에 표시한다. 전체 기존 이미지의 시설 위치는 미검증이므로 모두 미분류이다. 기존 사진 확대는 원본 ZIP이 서버에서 접근 가능한 경우에만 지원하며, 기본 경로는 저장소 최상위의 `daejeon_selected_frames.zip`이다. 다른 위치에서는 `RECOGNITION_LEGACY_ZIP`을 지정한다. 기존 자료의 촬영 시각·실제 인식 정확도는 없으며, 파일 갱신 시각을 수집 시각으로 해석하지 않는다.

카메라 수집은 기본적으로 꺼져 있다. 사용자가 명시적으로 동의한 뒤 OCR 호출 프레임과 ORB 워커 프레임을 각각의 성공·실패 결과와 함께 별도 API로 전송한다. ORB는 30초마다 최대 한 프레임을 선별한다. 길안내와 인식 결과는 이 업로드를 기다리지 않는다. 시설 선택 시 수집 건에 사용자 확인 ID를 연결한다. 관리자는 이후 재지정·승인·제외할 수 있다. 승인이 곧 운영 매처나 경로 데이터의 변경을 뜻하지 않는다.

서버는 OCR 단어 영역 밖을 검게 가리고 전화번호·이메일로 보이는 단어 영역을 제외한다. OCR 단어 영역이 없는 실패 프레임과 ORB 프레임은 16×16 회색조로 축소한 뒤 확대해 미리보기만 저장한다. 이미지가 손상됐거나 안전하게 처리할 수 없으면 메타데이터만 남긴다. 얼굴·개인정보 자동 검출을 완전히 보장할 수 없으므로 원본 프레임은 보존하지 않는다. 운영 수집 전 개인정보 검토가 필요하다.

OCR·ORB 간 중복 검사는 신규 이미지의 지각 해시를 사용한다. 유사 프레임은 이미지 파일 하나를 공유하고 각 엔진의 인식 결과는 별도 기록한다. 관리자 화면은 15초마다 신규 기록을 갱신한다. 검수 전 데이터는 자동 학습이나 인식 보정에 사용하지 않는다. OCR 응답 시간과 위치 정확도는 이 화면에서 산출하지 않는다.

현재 환경에서는 `RECOGNITION_STORAGE_DIR`가 설정되지 않았고 실제 Android 기기도 ADB에 연결되지 않았다. 로컬 파일 저장은 모듈 재로딩 후 조회 테스트를 통과했지만, 운영 재배포 후 영속성 및 실제 휴대폰의 촬영·업로드·관리 화면 반영은 저장소와 기기 연결 후 별도로 확인해야 한다.
# Verification on 2026-12-09

- Android Pixel 8 emulator virtual camera: consented ORB failure (`NEEDS_OCR`) produced a private pixelated image record. The admin API and page returned that record and image. The same record and image remained accessible after restarting the local server with the same storage directory.
- API smoke test: an OCR and ORB result referencing the same image shared one stored file; an unauthenticated image request returned 401; an admin reassignment was reflected in the record.
- `RECOGNITION_STORAGE_DIR` is not configured for the deployment environment. A local restart proves local file persistence only. Redeploy persistence requires a mounted private volume or equivalent storage, plus a deployment test. The admin page reports this as unverified.
- No physical Android device or configured CLOVA endpoint was available for a complete live OCR capture test. The emulator measurement observed collection requests but did not capture reliable before/after worker timing samples, so recognition speed impact and the one-second goal remain unverified.

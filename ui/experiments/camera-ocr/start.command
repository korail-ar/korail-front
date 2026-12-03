#!/bin/bash
# 대전역 카메라 위치찾기 — CLOVA 테스트 서버 + 폰용 임시 링크
# 사용법: NCP 콘솔에서 Secret Key [복사] → 이 파일 더블클릭
cd "$(dirname "$0")"

INVOKE_URL="${CLOVA_OCR_INVOKE_URL:?CLOVA_OCR_INVOKE_URL 환경변수를 먼저 설정하세요}"

# 1) Secret Key: 클립보드에서 읽어 .clova-secret 에 저장(다음부터는 파일 사용)
if [ ! -s .clova-secret ]; then
  CLIP="$(pbpaste | tr -d '[:space:]')"
  if [ ${#CLIP} -lt 20 ] || [[ "$CLIP" == http* ]]; then
    echo "❌ 클립보드에 Secret Key가 없어요. NCP 콘솔 > CLOVA OCR > API Gateway 연동 > Secret Key [복사] 후 다시 더블클릭하세요."
    read -n1 -p "아무 키나 누르면 닫힘"; exit 1
  fi
  printf '%s' "$CLIP" > .clova-secret; chmod 600 .clova-secret
  echo "✅ Secret Key 저장됨 (.clova-secret, 이 맥에만 보관)"
fi

# 2) node 확인
if ! command -v node >/dev/null; then
  echo "❌ Node.js가 없어요. https://nodejs.org 에서 설치 후 다시 실행하세요."; read -n1; exit 1
fi

# 3) cloudflared 준비 (없으면 Cloudflare 공식 GitHub 릴리스에서 이 폴더에 받기)
CF="$(command -v cloudflared || true)"
if [ -z "$CF" ]; then
  CF="./bin/cloudflared"
  if [ ! -x "$CF" ]; then
    echo "⬇️  cloudflared 받는 중..."
    mkdir -p bin
    ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && ARCH=amd64
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-${ARCH}.tgz" -o bin/cf.tgz \
      && tar -xzf bin/cf.tgz -C bin && chmod +x bin/cloudflared && xattr -d com.apple.quarantine bin/cloudflared 2>/dev/null
    rm -f bin/cf.tgz
    [ -x "$CF" ] || { echo "❌ cloudflared 설치 실패. 'brew install cloudflared' 후 다시 실행하세요."; read -n1; exit 1; }
  fi
fi

# 4) 터널 먼저 열고 주소 얻기
LOG=$(mktemp)
"$CF" tunnel --no-autoupdate --url http://localhost:8787 >"$LOG" 2>&1 &
CF_PID=$!
trap 'kill $CF_PID $SV_PID 2>/dev/null; rm -f "$LOG"' EXIT
URL=""
for i in $(seq 1 40); do
  URL=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | head -1)
  [ -n "$URL" ] && break; sleep 0.5
done
[ -n "$URL" ] || { echo "❌ 터널 주소를 못 받았어요:"; cat "$LOG"; read -n1; exit 1; }

# 5) 서버 실행 (키는 서버 환경변수에만)
export CLOVA_OCR_INVOKE_URL="$INVOKE_URL"
export CLOVA_OCR_SECRET="$(cat .clova-secret)"
export CLOVA_RATE_PER_MINUTE=6
export CLOVA_DAILY_LIMIT=30
export ALLOWED_ORIGINS="$URL"
export TRUST_PROXY=1
node server/server.mjs &
SV_PID=$!
sleep 1

clear
echo "=============================================="
echo "📱 폰에서 이 주소 열기:"
echo ""
echo "   $URL"
echo ""
echo "   설정 → 인식 엔진 → NAVER CLOVA OCR 선택"
echo "   (하루 30회 / 분당 6회 제한, 무료 월 100회)"
echo "=============================================="
echo "끝내려면 이 창을 닫거나 Ctrl+C"
# QR 코드(가능하면)
command -v qrencode >/dev/null && qrencode -t ANSIUTF8 "$URL"
wait $SV_PID

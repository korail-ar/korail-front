/*
 * 로컬/서버 실행본: 정적 화면 + CLOVA OCR 프록시
 *   node server/server.mjs            → http://127.0.0.1:8787
 * 환경변수
 *   CLOVA_OCR_INVOKE_URL, CLOVA_OCR_SECRET   (둘 다 있어야 CLOVA 사용)
 *   CLOVA_RATE_PER_MINUTE(6) CLOVA_DAILY_LIMIT(100) CLOVA_TIMEOUT_MS(15000) CLOVA_MAX_IMAGE_BYTES(4MB)
 *   HOST(127.0.0.1) PORT(8787) ALLOWED_ORIGINS(쉼표 구분) TRUST_PROXY(1이면 X-Forwarded-For 사용)
 * 공개 주소(HOST가 127.0.0.1/localhost가 아님)로 CLOVA를 켜려면 ALLOWED_ORIGINS와 CLOVA_DAILY_LIMIT을
 * 반드시 직접 지정해야 시작된다. 한도·보호 없는 유료 API 프록시가 열리지 않게 하기 위함.
 */
import http from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClovaHandler, readConfig } from './clova-adapter.mjs';

const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

/* 클라우드 서버용 추가 기능
 *   STATIC_DIR            정적 파일 폴더(기본 src). 배포 서버에서는 dist(단일 index.html)
 *   CLOVA_OCR_SECRET_FILE Secret을 이 파일에서 읽음(환경변수 대신). 파일 권한 600.
 *   SETUP_TOKEN           설정되면 /setup?token=… 에서 사용자가 직접 Secret을 붙여넣어 저장(CLOVA_OCR_SECRET_FILE 필요).
 *                         저장 후 프로세스를 종료 → systemd가 다시 시작하며 새 Secret 적용.
 */
function secretFromFile(env) {
  const f = env.CLOVA_OCR_SECRET_FILE;
  if (!f || env.CLOVA_OCR_SECRET || !existsSync(f)) return env;
  return { ...env, CLOVA_OCR_SECRET: readFileSync(f, 'utf8').trim() };
}
const tokenOk = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length >= 16 && timingSafeEqual(x, y); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function setupPage(token, msg, configured) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>CLOVA 키 설정</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;max-width:520px;margin:40px auto;padding:0 18px;color:#1b2440}input,button{font-size:16px;width:100%;padding:12px;border-radius:10px;box-sizing:border-box}input{border:1px solid #c9d2ea}button{background:#3d5afe;color:#fff;border:0;margin-top:12px}p{line-height:1.5}.ok{color:#1b7a3a}.warn{color:#8f2c24}</style></head><body>
<h2>CLOVA Secret Key 설정</h2>
<p>현재 상태: <b class="${configured ? 'ok' : 'warn'}">${configured ? '키 설정됨' : '키 없음'}</p>
${msg ? `<p><b>${esc(msg)}</b></p>` : ''}
<p>NCP 콘솔 → CLOVA OCR → Domain → <b>API Gateway 연동</b> → Secret Key <b>[복사]</b> 후 아래에 붙여넣고 저장하세요. 키는 이 서버의 파일에만 저장되고 화면·응답에는 다시 나오지 않아요.</p>
<form method="post" action="/setup"><input type="hidden" name="token" value="${esc(token)}"><input name="secret" type="password" autocomplete="off" placeholder="Secret Key 붙여넣기" required><button>저장</button></form>
<p><a href="/">← 앱으로</a></p></body></html>`;
}

export function createServer({ env: rawEnv = process.env, fetchImpl, onSecretSaved } = {}) {
  const env = secretFromFile(rawEnv);
  const ROOT = env.STATIC_DIR || DEFAULT_ROOT;
  const host = env.HOST || '127.0.0.1';
  const local = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const cfg = readConfig(env);
  if (!local && cfg.invokeUrl && cfg.secret && (!cfg.allowedOrigins.length || !cfg.dailyLimitExplicit)) {
    throw new Error('공개 주소에서 CLOVA 프록시를 켜려면 ALLOWED_ORIGINS와 CLOVA_DAILY_LIMIT을 지정해야 합니다.');
  }
  const clova = createClovaHandler({ env, fetchImpl });
  const maxBody = Math.ceil(cfg.maxBytes * 1.4) + 4096;

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/setup' && env.SETUP_TOKEN && env.CLOVA_OCR_SECRET_FILE) {
        const html = (s, body) => { res.writeHead(s, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }); res.end(body); };
        if (req.method === 'GET') return tokenOk(url.searchParams.get('token'), env.SETUP_TOKEN) ? html(200, setupPage(env.SETUP_TOKEN, '', clova.configured)) : html(403, '설정 링크가 올바르지 않아요.');
        if (req.method === 'POST') {
          let b = ''; for await (const c of req) { b += c; if (b.length > 4096) return html(413, '너무 커요.'); }
          const f = new URLSearchParams(b);
          if (!tokenOk(f.get('token'), env.SETUP_TOKEN)) return html(403, '설정 링크가 올바르지 않아요.');
          const secret = String(f.get('secret') || '').trim();
          if (!/^[A-Za-z0-9+/=_-]{20,200}$/.test(secret)) return html(400, setupPage(env.SETUP_TOKEN, '키 형식이 아니에요. [복사] 버튼으로 복사한 값을 그대로 붙여넣어 주세요.', clova.configured));
          await mkdir(dirname(env.CLOVA_OCR_SECRET_FILE), { recursive: true });
          await writeFile(env.CLOVA_OCR_SECRET_FILE, secret, { mode: 0o600 });
          html(200, setupPage(env.SETUP_TOKEN, '저장했어요. 3초 뒤 서버가 새 키로 다시 시작해요. 앱으로 돌아가 테스트하세요.', clova.configured));
          console.log(`[${new Date().toLocaleTimeString('ko-KR')}] Secret Key 저장됨 → 재시작`);
          (onSecretSaved || (() => setTimeout(() => process.exit(0), 500)))();
          return;
        }
      }
      if (url.pathname === '/api/ocr/status' && req.method === 'GET') return send(res, 200, { clova: clova.status() });
      if (url.pathname === '/api/ocr/clova') {
        if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
        if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { ok: false, error: 'JSON_ONLY', message: 'application/json으로 보내 주세요.' });
        const tooBigMsg = { ok: false, engine: 'clova', error: 'TOO_LARGE', message: '이미지가 너무 커요.' };
        if (Number(req.headers['content-length'] || 0) > maxBody * 4) { res.setHeader('Connection', 'close'); send(res, 413, tooBigMsg); return req.destroy(); }
        const chunks = []; let size = 0; let tooBig = false;
        for await (const c of req) {
          size += c.length;
          if (size > maxBody) tooBig = true;            // 저장은 멈추고 나머지는 버리며 읽음 (응답이 끊기지 않게)
          if (size > maxBody * 4) { res.setHeader('Connection', 'close'); send(res, 413, tooBigMsg); return req.destroy(); }
          if (!tooBig) chunks.push(c);
        }
        if (tooBig) return send(res, 413, tooBigMsg);
        let input; try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { ok: false, engine: 'clova', error: 'BAD_JSON', message: '요청 JSON을 읽을 수 없어요.' }); }
        const ip = env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress;
        const out = await clova.handle({ ip, origin: req.headers.origin || '', input });
        const b = out.body || {};
        console.log(`[${new Date().toLocaleTimeString('ko-KR')}] OCR ${out.status} ${b.ok ? `성공 (CLOVA ${b.upstreamMs}ms) · ` + JSON.stringify(String(b.text || '').slice(0, 40)) : (b.error || '') + ' ' + (b.upstreamStatus || '') + ' ' + (b.upstreamCode || '') + ' ' + (b.message || '')}`);
        return send(res, out.status, out.body);
      }
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      if (!p || p.endsWith('/')) p += 'index.html';
      const file = join(ROOT, p);
      if (!file.startsWith(ROOT)) return send(res, 403, { error: 'FORBIDDEN' });
      const s = await stat(file).catch(() => null);
      if (!s || !s.isFile()) return send(res, 404, { error: 'NOT_FOUND' });
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(await readFile(file));
    } catch (e) {
      send(res, 500, { ok: false, error: 'SERVER_ERROR' });
    }
  });
  return { server, host, port: Number(env.PORT || 8787), clova };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server, host, port, clova } = createServer();
  server.listen(port, host, () => {
    console.log(`대전역 카메라 위치 확인: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(clova.configured ? `CLOVA 프록시 사용 가능 (분당 ${clova.status().perMinute}회, 하루 ${clova.status().dailyLimit}회)` : 'CLOVA 미설정: CLOVA_OCR_INVOKE_URL / CLOVA_OCR_SECRET 환경변수가 없어 CLOVA 엔진은 "미설정"으로 표시됩니다.');
  });
}

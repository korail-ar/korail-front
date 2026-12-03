/* ===== NCP Cloud Functions 진입점 =====
 * 기본 파라미터(콘솔 > 액션 > 기본 파라미터)로 설정:
 *   CLOVA_OCR_INVOKE_URL, CLOVA_OCR_SECRET(사용자가 직접 입력), ALLOWED_ORIGINS(웹페이지 주소, 쉼표 구분),
 *   CLOVA_RATE_PER_MINUTE, CLOVA_DAILY_LIMIT
 * API Gateway 트리거(HTTP 방식): __ow_method / __ow_headers / __ow_body(base64일 수 있음) / __ow_path 로 받음.
 * 응답: { statusCode, headers, body }.
 * 주의: 호출 제한은 함수 컨테이너 메모리 기준(컨테이너가 바뀌면 초기화) → API Gateway 쪽 제한·CLOVA 무료 한도와 함께 씀.
 */
const https = require('node:https');
function httpsFetch(url, opts) { // fetch가 없는 런타임 대비 최소 구현
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ method: opts.method || 'GET', hostname: u.hostname, path: u.pathname + u.search, headers: opts.headers }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, json: async () => JSON.parse(text) }); });
    });
    req.on('error', reject);
    if (opts.signal) opts.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; req.destroy(e); });
    if (opts.body) req.write(opts.body); req.end();
  });
}
let cached = null; // 같은 컨테이너에서 재사용(분당·하루 카운터 유지)
function handlerFor(params) {
  const env = {};
  ['CLOVA_OCR_INVOKE_URL', 'CLOVA_OCR_SECRET', 'ALLOWED_ORIGINS', 'CLOVA_RATE_PER_MINUTE', 'CLOVA_DAILY_LIMIT', 'CLOVA_TIMEOUT_MS', 'CLOVA_MAX_IMAGE_BYTES', 'CLOVA_OCR_LANG'].forEach((k) => { if (params[k] != null) env[k] = String(params[k]); });
  const key = JSON.stringify(env);
  if (!cached || cached.key !== key) cached = { key, h: createClovaHandler({ env, fetchImpl: typeof fetch === 'function' ? fetch : httpsFetch }) };
  return cached.h;
}
function parseBody(params) {
  if (typeof params.image === 'string') return { image: params.image, format: params.format }; // JSON 본문이 파라미터로 풀려 들어온 경우
  let b = params.__ow_body;
  if (b == null) return null;
  if (typeof b === 'object') return b;
  b = String(b);
  try { return JSON.parse(b); } catch (_) {}
  try { return JSON.parse(Buffer.from(b, 'base64').toString('utf8')); } catch (_) {}
  return null;
}
async function main(params) {
  params = params || {};
  const h = handlerFor(params);
  const hdrs = params.__ow_headers || {};
  const origin = hdrs.origin || hdrs.Origin || '';
  const allowed = h.config.allowedOrigins;
  const cors = { 'Access-Control-Allow-Origin': allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin', 'Cache-Control': 'no-store' };
  const reply = (statusCode, body) => ({ statusCode, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' }, body });
  const method = String(params.__ow_method || (params.image ? 'post' : 'get')).toLowerCase();
  if (method === 'options') return { statusCode: 204, headers: cors };
  if (method === 'get') return reply(200, { ok: true, clova: h.status() });
  if (method !== 'post') return reply(405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  const input = parseBody(params);
  if (!input) return reply(400, { ok: false, engine: 'clova', error: 'BAD_JSON', message: '요청 본문을 읽을 수 없어요.' });
  const ip = String(hdrs['x-forwarded-for'] || hdrs['X-Forwarded-For'] || 'unknown').split(',')[0].trim();
  const out = await h.handle({ ip, origin, input });
  return reply(out.status, out.body);
}
exports.main = main;

/* eslint-disable */
/*
 * CLOVA General OCR 서버 어댑터
 * - X-OCR-SECRET은 서버 환경변수(CLOVA_OCR_SECRET)에만 둔다. 브라우저로 보내거나 응답에 넣지 않는다.
 * - 요청 검사: base64 이미지, jpg/jpeg/png, 실제 파일 시그니처, 최대 크기
 * - 호출 제한: IP별 분당 제한 + 서버 전체 하루 제한 (메모리 기준, 프로세스 재시작 시 초기화)
 * - 타임아웃, 오류 구분: 미설정 / 인증 실패 / CLOVA 호출 한도(0023) / CLOVA 속도 제한(0025·HTTP 429) / 로컬 제한
 * 공식 규격: https://api.ncloud-docs.com/docs/en/ai-application-service-ocr-ocr
 */
import { randomUUID } from 'node:crypto';

const MAGIC = { jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47] };

export function readConfig(env) {
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
  return {
    invokeUrl: (env.CLOVA_OCR_INVOKE_URL || '').trim(),
    secret: (env.CLOVA_OCR_SECRET || '').trim(),
    perMinute: num(env.CLOVA_RATE_PER_MINUTE, 6),
    dailyLimit: num(env.CLOVA_DAILY_LIMIT, 100),
    dailyLimitExplicit: !!env.CLOVA_DAILY_LIMIT,
    timeoutMs: num(env.CLOVA_TIMEOUT_MS, 15000),
    maxBytes: num(env.CLOVA_MAX_IMAGE_BYTES, 4 * 1024 * 1024),
    lang: (env.CLOVA_OCR_LANG || 'ko').trim(),
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

const err = (status, error, message, extra) => ({ status, body: { ok: false, engine: 'clova', error, message, ...(extra || {}) } });

export function createClovaHandler({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const cfg = readConfig(env);
  const configured = !!(cfg.invokeUrl && cfg.secret);
  const perIp = new Map();
  const daily = { day: '', count: 0 };

  function status() {
    return { configured, perMinute: cfg.perMinute, dailyLimit: cfg.dailyLimit, usedToday: daily.day === dayKey() ? daily.count : 0, maxImageBytes: cfg.maxBytes, formats: ['jpg', 'jpeg', 'png'] };
  }
  function dayKey() { return new Date(now() + 9 * 3600e3).toISOString().slice(0, 10); } // KST 기준 날짜

  function checkLimits(ip) {
    const t = now();
    const list = (perIp.get(ip) || []).filter((x) => t - x < 60e3);
    if (list.length >= cfg.perMinute) return err(429, 'LOCAL_RATE_LIMIT', `1분에 ${cfg.perMinute}회까지만 호출할 수 있어요. 잠시 후 다시 시도해 주세요.`, { retryAfterSec: Math.ceil((60e3 - (t - list[0])) / 1000) });
    const k = dayKey();
    if (daily.day !== k) { daily.day = k; daily.count = 0; }
    if (daily.count >= cfg.dailyLimit) return err(429, 'LOCAL_DAILY_LIMIT', `오늘 CLOVA 호출 한도(${cfg.dailyLimit}회)를 모두 썼어요.`);
    list.push(t); perIp.set(ip, list); daily.count++;
    return null;
  }

  function validate(input) {
    if (!input || typeof input !== 'object') return err(400, 'BAD_REQUEST', '요청 형식이 올바르지 않아요.');
    const format = String(input.format || '').toLowerCase();
    if (!MAGIC[format]) return err(415, 'UNSUPPORTED_FORMAT', 'jpg, jpeg, png 이미지만 보낼 수 있어요.');
    const b64 = typeof input.image === 'string' ? input.image.replace(/^data:image\/[a-z]+;base64,/, '') : '';
    if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return err(400, 'BAD_IMAGE', '이미지 데이터가 비어 있거나 base64 형식이 아니에요.');
    const approx = Math.floor((b64.length * 3) / 4);
    if (approx > cfg.maxBytes) return err(413, 'TOO_LARGE', `이미지가 너무 커요 (최대 ${Math.round(cfg.maxBytes / 1024 / 1024)}MB).`);
    const head = Buffer.from(b64.slice(0, 16), 'base64');
    if (!MAGIC[format].every((v, i) => head[i] === v)) return err(415, 'FORMAT_MISMATCH', '이미지 내용이 지정한 형식과 달라요.');
    return { format, b64 };
  }

  async function handle({ ip = 'unknown', origin = '', input }) {
    if (!configured) return err(503, 'NOT_CONFIGURED', '서버에 CLOVA_OCR_INVOKE_URL과 CLOVA_OCR_SECRET이 설정되지 않았어요.');
    if (cfg.allowedOrigins.length && origin && !cfg.allowedOrigins.includes(origin)) return err(403, 'ORIGIN_NOT_ALLOWED', '허용되지 않은 사이트에서 온 요청이에요.');
    const v = validate(input);
    if (v.status) return v;
    const limited = checkLimits(ip);
    if (limited) return limited;

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), cfg.timeoutMs);
    let res, json; const tUp = Date.now();
    try {
      res = await fetchImpl(cfg.invokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OCR-SECRET': cfg.secret },
        body: JSON.stringify({ version: 'V2', requestId: randomUUID(), timestamp: now(), lang: cfg.lang, images: [{ format: v.format, name: 'frame', data: v.b64 }] }),
        signal: ac.signal,
      });
      json = await res.json().catch(() => null);
    } catch (e) {
      if (e && e.name === 'AbortError') return err(504, 'TIMEOUT', `CLOVA 응답이 ${Math.round(cfg.timeoutMs / 1000)}초 안에 오지 않았어요.`);
      return err(502, 'UPSTREAM_UNREACHABLE', 'CLOVA 서버에 연결하지 못했어요.');
    } finally { clearTimeout(timer); }

    const code = json && (json.code || (json.error && json.error.errorCode)) ? String(json.code || json.error.errorCode) : '';
    if (!res.ok) {
      if (res.status === 401 || code === '0002') return err(502, 'AUTH_FAILED', 'CLOVA Secret Key 인증에 실패했어요. 서버 환경변수를 확인해 주세요.', { upstreamStatus: res.status, upstreamCode: code || null });
      if (code === '0023') return err(429, 'UPSTREAM_QUOTA', 'CLOVA 호출 한도에 도달했어요.', { upstreamStatus: res.status, upstreamCode: code });
      if (code === '0025' || res.status === 429) return err(429, 'UPSTREAM_RATE_LIMIT', 'CLOVA 호출 속도 제한에 걸렸어요. 잠시 후 다시 시도해 주세요.', { upstreamStatus: res.status, upstreamCode: code || null });
      if (code === '0001') return err(502, 'BAD_INVOKE_URL', 'CLOVA Invoke URL이 올바르지 않아요.', { upstreamStatus: res.status, upstreamCode: code });
      return err(502, 'UPSTREAM_ERROR', 'CLOVA가 오류를 돌려줬어요.', { upstreamStatus: res.status, upstreamCode: code || null });
    }
    const img = json && Array.isArray(json.images) ? json.images[0] : null;
    if (!img || img.inferResult !== 'SUCCESS') return err(502, 'OCR_FAILED', 'CLOVA가 이미지를 읽지 못했어요.', { inferResult: img ? img.inferResult : null });
    const fields = Array.isArray(img.fields) ? img.fields : [];
    let text = '';
    fields.forEach((f) => { text += (f.inferText || '') + (f.lineBreak ? '\n' : ' '); });
    const confs = fields.map((f) => f.inferConfidence).filter((x) => typeof x === 'number');
    const textFields = fields.map((f) => ({
      text: String(f.inferText || ''),
      confidence: typeof f.inferConfidence === 'number' ? f.inferConfidence : null,
      vertices: Array.isArray(f.boundingPoly?.vertices)
        ? f.boundingPoly.vertices.map((p) => ({ x: Number(p.x), y: Number(p.y) })) : [],
      lineBreak: Boolean(f.lineBreak),
    }));
    return { status: 200, body: { ok: true, engine: 'clova', text: text.replace(/ +\n/g, '\n').trim(), confidence: confs.length ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 100) : null, fieldCount: fields.length, fields: textFields, upstreamMs: Date.now() - tUp } };
  }

  return { handle, status, config: { ...cfg, secret: undefined, invokeUrl: cfg.invokeUrl ? '(set)' : '' }, configured };
}

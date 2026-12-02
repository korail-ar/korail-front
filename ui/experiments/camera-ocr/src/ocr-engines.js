/*
 * OCR 엔진 모듈 (화면·시설 매칭과 분리)
 * 모든 엔진의 결과 형태: { text, engine, confidence|null }
 *   confidence는 "OCR이 글자를 읽은 신뢰도"일 뿐 위치 정확도가 아니다.
 * 실패는 OcrError(code, message)로 던진다.
 *   code: NO_KEY | NOT_CONFIGURED | NO_SERVER | AUTH | QUOTA | RATE_LIMIT | TIMEOUT | NETWORK | BAD_IMAGE | ENGINE | ABORTED
 */
(function (root) {
  class OcrError extends Error { constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra || {}); } }

  /* ---------- 이미지 준비 ---------- */
  function cloudShot(src, r) { // 컬러 JPEG, 긴 변 최대 960px (간판 크롭이면 충분, 업로드·처리 시간 단축)
    const k = Math.min(1, 960 / Math.max(r.w, r.h)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(r.w * k)); cv.height = Math.max(1, Math.round(r.h * k));
    cv.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL('image/jpeg', 0.7);
    return { canvas: cv, b64: url.split(',')[1], format: 'jpg', thumb: url };
  }
  function grayShot(src, r) { // Tesseract용: 확대 + 회색조 + 대비
    const sw = r.w, target = Math.min(1800, Math.max(1000, sw)), scale = Math.min(3, target / sw);
    const cv = document.createElement('canvas'); cv.width = Math.round(sw * scale); cv.height = Math.round(r.h * scale);
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
    const thumbCv = document.createElement('canvas'); thumbCv.width = Math.min(cv.width, 640); thumbCv.height = Math.round(cv.height * thumbCv.width / cv.width);
    thumbCv.getContext('2d').drawImage(cv, 0, 0, thumbCv.width, thumbCv.height);
    const im = g.getImageData(0, 0, cv.width, cv.height), d = im.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0; d[i] = y; hist[y]++; }
    const total = d.length / 4; let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) { acc += hist[lo]; if (acc > total * 0.02) break; } acc = 0;
    for (; hi > 0; hi--) { acc += hist[hi]; if (acc > total * 0.02) break; }
    const span = Math.max(40, hi - lo);
    for (let i = 0; i < d.length; i += 4) { let v = (d[i] - lo) * 255 / span; v = v < 0 ? 0 : v > 255 ? 255 : v; d[i] = d[i + 1] = d[i + 2] = v; }
    g.putImageData(im, 0, 0);
    return { canvas: cv, thumb: thumbCv.toDataURL('image/jpeg', 0.75) };
  }

  async function withTimeout(ms, outerSignal, fn) {
    const ac = new AbortController(); let timedOut = false;
    const t = setTimeout(() => { timedOut = true; ac.abort(); }, ms);
    const onAbort = () => ac.abort();
    if (outerSignal) { if (outerSignal.aborted) ac.abort(); else outerSignal.addEventListener('abort', onAbort); }
    try { return await fn(ac.signal); }
    catch (e) {
      if (e && e.name === 'AbortError') throw timedOut ? new OcrError('TIMEOUT', `응답이 ${Math.round(ms / 1000)}초 안에 오지 않았어요.`) : new OcrError('ABORTED', '취소했어요.');
      throw e;
    } finally { clearTimeout(t); if (outerSignal) outerSignal.removeEventListener('abort', onAbort); }
  }

  /* ---------- Google Cloud Vision (브라우저에서 직접 호출, 테스트용 키) ---------- */
  function visionError(status, err) {
    const m = (err && err.message) || '';
    if (/API key not valid|API_KEY_INVALID/i.test(m)) return new OcrError('AUTH', 'Vision API 키가 올바르지 않아요.', { detail: m, status });
    if (/referer|referrer/i.test(m)) return new OcrError('AUTH', '이 사이트 주소가 API 키의 허용 웹사이트 목록에 없어요.', { detail: m, status });
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(m)) return new OcrError('AUTH', '이 프로젝트에서 Cloud Vision API가 켜져 있지 않아요.', { detail: m, status });
    if (/billing/i.test(m)) return new OcrError('AUTH', '프로젝트에 결제 계정이 연결되지 않았어요.', { detail: m, status });
    if (/not authorized to use this API|API_KEY_SERVICE_BLOCKED/i.test(m)) return new OcrError('AUTH', 'API 키 제한에 Cloud Vision API가 빠져 있어요.', { detail: m, status });
    if (status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(m)) return new OcrError('QUOTA', 'Vision 호출 한도(할당량)를 넘었어요. 잠시 후 다시 시도해 주세요.', { detail: m, status });
    return new OcrError('ENGINE', 'Vision 요청이 실패했어요.', { detail: m, status });
  }
  const vision = {
    id: 'vision', label: 'Google Cloud Vision', cloud: true, imageKind: 'color',
    transmit: '인식할 때 카메라 프레임(또는 사진)을 Google Cloud로 전송해요.',
    async check(settings) { return settings.apiKey ? { ok: true } : { ok: false, code: 'NO_KEY', message: 'Vision API 키가 없어요. 설정에서 넣어 주세요.' }; },
    async recognize(shot, settings, signal) {
      if (!settings.apiKey) throw new OcrError('NO_KEY', 'Vision API 키가 없어요. 설정에서 넣어 주세요.');
      return withTimeout(15000, signal, async (sig) => {
        let res;
        try {
          res = await fetch('https://vision.googleapis.com/v1/images:annotate?key=' + encodeURIComponent(settings.apiKey), {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: sig,
            body: JSON.stringify({ requests: [{ image: { content: shot.b64 }, features: [{ type: 'TEXT_DETECTION' }], imageContext: { languageHints: ['ko', 'en'] } }] }),
          });
        } catch (e) { if (e.name === 'AbortError') throw e; throw new OcrError('NETWORK', 'Vision 서버에 연결하지 못했어요 (네트워크 또는 이 페이지의 보안 정책 차단).'); }
        const j = await res.json().catch(() => ({}));
        if (!res.ok || j.error) throw visionError(res.status, j.error);
        const r = (j.responses && j.responses[0]) || {};
        if (r.error) throw visionError(res.status, r.error);
        const text = ((r.fullTextAnnotation && r.fullTextAnnotation.text) || (r.textAnnotations && r.textAnnotations[0] && r.textAnnotations[0].description) || '').trim();
        const confs = [];
        ((r.fullTextAnnotation && r.fullTextAnnotation.pages) || []).forEach((p) => (p.blocks || []).forEach((b) => { if (typeof b.confidence === 'number') confs.push(b.confidence); }));
        return { text, engine: 'vision', confidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length * 100) : null };
      });
    },
  };

  /* ---------- NAVER CLOVA OCR (반드시 서버 프록시 경유, Secret은 서버에만) ---------- */
  let clovaStatusP = null;
  const clova = {
    id: 'clova', label: 'NAVER CLOVA OCR (서버 경유)', cloud: true, imageKind: 'color',
    transmit: '인식할 때 카메라 프레임(또는 사진)을 이 서비스의 서버를 거쳐 NAVER CLOVA로 전송해요.',
    status(force) {
      if (!clovaStatusP || force) clovaStatusP = fetch(window.__CLOVA_API || 'api/ocr/status', { cache: 'no-store' }).then(async (r) => {
        if (!r.ok) return { server: false };
        const j = await r.json().catch(() => null);
        return j && j.clova ? { server: true, ...j.clova } : { server: false };
      }).catch(() => ({ server: false }));
      return clovaStatusP;
    },
    async check() {
      const s = await this.status();
      if (!s.server) return { ok: false, code: 'NO_SERVER', message: '이 주소에는 CLOVA 프록시 서버가 없어요 (정적 배포). 로컬 실행본(server.mjs)이나 서버 배포에서만 쓸 수 있어요.' };
      if (!s.configured) return { ok: false, code: 'NOT_CONFIGURED', message: '서버에 CLOVA Invoke URL·Secret Key가 아직 설정되지 않았어요.' };
      return { ok: true };
    },
    async recognize(shot, settings, signal) {
      return withTimeout(20000, signal, async (sig) => {
        let res;
        try { res = await fetch(window.__CLOVA_API || 'api/ocr/clova', { method: 'POST', headers: { 'Content-Type': window.__CLOVA_API ? 'text/plain;charset=UTF-8' : 'application/json' }, body: JSON.stringify({ image: shot.b64, format: shot.format || 'jpg' }), signal: sig }); }
        catch (e) { if (e.name === 'AbortError') throw e; throw new OcrError('NETWORK', 'CLOVA 프록시 서버에 연결하지 못했어요.'); }
        if (res.status === 404) throw new OcrError('NO_SERVER', '이 주소에는 CLOVA 프록시 서버가 없어요.');
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.ok) return { text: (j.text || '').trim(), engine: 'clova', confidence: typeof j.confidence === 'number' ? j.confidence : null, upstreamMs: j.upstreamMs, bytes: shot.b64.length };
        const map = { NOT_CONFIGURED: 'NOT_CONFIGURED', AUTH_FAILED: 'AUTH', BAD_INVOKE_URL: 'AUTH', UPSTREAM_QUOTA: 'QUOTA', LOCAL_DAILY_LIMIT: 'QUOTA', UPSTREAM_RATE_LIMIT: 'RATE_LIMIT', LOCAL_RATE_LIMIT: 'RATE_LIMIT', TIMEOUT: 'TIMEOUT', TOO_LARGE: 'BAD_IMAGE', UNSUPPORTED_FORMAT: 'BAD_IMAGE', FORMAT_MISMATCH: 'BAD_IMAGE', BAD_IMAGE: 'BAD_IMAGE' };
        if (!j.error && [502, 503, 504, 520, 521, 522, 523, 524, 530].includes(res.status)) throw new OcrError('NETWORK', `맥의 OCR 서버에 연결이 안 돼요 (${res.status}). 맥이 잠자기 상태이거나 터미널 창(start.command)이 꺼졌는지 확인해 주세요.`, { status: res.status });
        throw new OcrError(map[j.error] || 'ENGINE', (j.message || `CLOVA 요청이 실패했어요 (${res.status}).`) + (j.error ? ` [${j.error}${j.upstreamCode ? ' ' + j.upstreamCode : ''}]` : ''), { status: res.status, serverCode: j.error, retryAfterSec: j.retryAfterSec });
      });
    },
  };

  /* ---------- Tesseract.js (브라우저 안에서 처리, 이미지 전송 없음) ---------- */
  const tess = { worker: null, loading: null, onProgress: null, lastLog: 0 };
  function tessWorker() {
    if (tess.worker) return Promise.resolve(tess.worker);
    if (tess.loading) return tess.loading;
    tess.loading = (async () => {
      if (!root.Tesseract) throw new OcrError('ENGINE', 'Tesseract 라이브러리를 불러오지 못했어요.');
      tess.lastLog = Date.now();
      const make = root.Tesseract.createWorker(['kor', 'eng'], 1, { logger: (m) => { tess.lastLog = Date.now(); tess.onProgress && tess.onProgress(m); }, errorHandler: () => {} });
      let t; const watchdog = new Promise((_, rej) => { t = setInterval(() => { if (Date.now() - tess.lastLog > 25000) { clearInterval(t); rej(new OcrError('TIMEOUT', 'OCR 글자 데이터를 받는 중 응답이 멈췄어요.')); } }, 1500); });
      try { const w = await Promise.race([make, watchdog]); tess.worker = w; return w; }
      finally { clearInterval(t); make.then((w) => { if (tess.worker !== w) w.terminate(); }, () => {}); }
    })();
    tess.loading.catch(() => { tess.loading = null; });
    return tess.loading;
  }
  const tesseract = {
    id: 'tesseract', label: 'Tesseract.js (브라우저 안)', cloud: false, imageKind: 'gray',
    transmit: '이미지를 서버로 보내지 않고 이 기기 브라우저 안에서 읽어요 (처음 한 번 글자 데이터만 내려받음).',
    async check() { return root.Tesseract ? { ok: true } : { ok: false, code: 'ENGINE', message: 'Tesseract 라이브러리를 불러오지 못했어요.' }; },
    async recognize(shot, settings, signal) {
      const w = await tessWorker();
      if (signal && signal.aborted) throw new OcrError('ABORTED', '취소했어요.');
      await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
      const { data } = await w.recognize(shot.canvas);
      if (signal && signal.aborted) throw new OcrError('ABORTED', '취소했어요.');
      return { text: (data.text || '').trim(), engine: 'tesseract', confidence: Math.round(data.confidence || 0) };
    },
    set onProgress(fn) { tess.onProgress = fn; },
  };

  /* ---------- 모의 OCR: 사람이 입력한 글자 (테스트 전용) ---------- */
  const mock = {
    id: 'mock', label: '모의 OCR (직접 입력)', cloud: false, imageKind: null,
    transmit: '실제 OCR이 아니에요. 입력한 글자로 시설 매칭만 확인해요.',
    async check() { return { ok: true }; },
    async recognize(text) { return { text: String(text || '').trim(), engine: 'mock', confidence: null }; },
  };

  root.OcrEngines = { OcrError, engines: { vision, clova, tesseract, mock }, cloudShot, grayShot, prepare: (engine, src, rect) => (engine.imageKind === 'gray' ? grayShot(src, rect) : cloudShot(src, rect)) };
})(typeof globalThis !== 'undefined' ? globalThis : this);

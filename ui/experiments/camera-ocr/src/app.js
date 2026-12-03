/* 대전역 카메라 위치 확인 — 화면 흐름
 * 안전한 곳에 멈추기 → 카메라/사진/모의 입력 → 선명한 프레임 인식 → 읽은 글자 + 시설 후보(층 선택) → 시설 앞인지 확인 → NEAR_FACILITY
 * OCR 엔진: ocr-engines.js / 시설 매칭: matcher.js (서로 독립)
 */
(async function () {
  const $ = (s) => document.querySelector(s);
  const c = $('#content');
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const icon = (id, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#${id}"/></svg>`;
  const { engines, OcrError, prepare } = window.OcrEngines;
  const M = window.CamMatcher;

  /* ---------- 데이터 ---------- */
  let DATA = window.__FACILITIES || null;
  if (!DATA) { try { DATA = await (await fetch('facilities.json', { cache: 'no-cache' })).json(); } catch (e) { c.innerHTML = '<div class="pad"><h2>시설 데이터를 불러오지 못했어요</h2><p class="sub">facilities.json 위치를 확인해 주세요.</p></div>'; return; } }
  $('#facCount').textContent = DATA.facilities.length; $('#srcDate').textContent = DATA.sourceDate;
  const FLOORS = M.allFloors(DATA);

  /* ---------- 설정 (Vision 테스트 키만 이 기기에 저장. CLOVA 키는 절대 브라우저에 두지 않음) ---------- */
  const store = { get(k, d) { try { const v = localStorage.getItem('camloc.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('camloc.' + k, JSON.stringify(v)); } catch (e) {} } };
  const old = store.get('settings', null) || (() => { try { return JSON.parse(localStorage.getItem('ocrtest.settings') || 'null'); } catch (e) { return null; } })() || {};
  const settings = { engine: ['vision', 'clova', 'tesseract'].includes(old.engine) ? old.engine : 'vision', apiKey: old.apiKey || '', maxCalls: old.maxCalls || 60, crop: old.crop !== false };
  const saveSettings = () => store.set('settings', settings);
  let log = store.get('log', []);
  const engine = () => engines[settings.engine];

  /* ---------- 상태 ---------- */
  let state = 'intro', stream = null, runId = 0, inflightAbort = null, camError = '';
  const cur = { ocr: null, source: null, thumb: null, ms: 0, edited: false, floors: new Set(), match: null, chosen: null, confirmed: null };
  const vs = { prevThumb: null, stable: 0, sentThumb: null, inflight: false, calls: 0, lastSentAt: 0, lastStatus: '' };
  const auto = { on: false, timer: null, token: 0 };

  /* 이전 인식이 늦게 도착해 화면을 덮어쓰지 않도록: 화면 전환·취소·재시작마다 runId 증가 */
  function invalidate() { runId++; if (inflightAbort) { inflightAbort.abort(); inflightAbort = null; } vs.inflight = false; }
  function stopCamera() { auto.on = false; clearTimeout(auto.timer); if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  function stopAll() { stopCamera(); invalidate(); }
  window.__camlocDebug = { get runId() { return runId; }, get state() { return state; }, get stream() { return stream; }, vs, cur, settings };

  /* ---------- 프레임 선별 (서버로 영상 전체를 보내지 않음) ---------- */
  function cropRect(v, box) {
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!settings.crop || !box) return { x: 0, y: 0, w: vw, h: vh };
    const vr = v.getBoundingClientRect(), br = box.getBoundingClientRect(), s = Math.max(vr.width / vw, vr.height / vh), ox = (vr.width - vw * s) / 2, oy = (vr.height - vh * s) / 2;
    let x = (br.left - vr.left - ox) / s, y = (br.top - vr.top - oy) / s, w = br.width / s, h = br.height / s; const px = w * 0.08, py = h * 0.15;
    x = Math.max(0, x - px); y = Math.max(0, y - py); w = Math.min(vw - x, w + px * 2); h = Math.min(vh - y, h + py * 2);
    return { x, y, w, h };
  }
  const tcv = document.createElement('canvas'); tcv.width = 32; tcv.height = 24; const tg = tcv.getContext('2d', { willReadFrequently: true });
  function grayThumb(src, r) { tg.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, 32, 24); const d = tg.getImageData(0, 0, 32, 24).data, a = new Uint8Array(768); let lo = 255, hi = 0; for (let i = 0, j = 0; i < d.length; i += 4, j++) { const y = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 | 0; a[j] = y; if (y < lo) lo = y; if (y > hi) hi = y; } return { a, span: hi - lo }; }
  // 흔들림 비교: 8x6으로 더 뭉개고(미세 떨림·모니터 깜빡임 무시) 밝기 평균을 빼서(자동 노출 변화 무시) 비교
  function coarse(p) { if (p.c) return p.c; const c = new Float32Array(48); for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) c[(y >> 2) * 8 + (x >> 2)] += p.a[y * 32 + x] / 16; let m = 0; for (let i = 0; i < 48; i++) m += c[i]; m /= 48; for (let i = 0; i < 48; i++) c[i] -= m; return (p.c = c); }
  function tdiff(p, q) { const a = coarse(p), b = coarse(q); let s = 0; for (let i = 0; i < 48; i++) s += Math.abs(a[i] - b[i]); return s / 48; }
  const STILL = 9, MOVING = 28, CHANGED = 10, STABLE_FRAMES = 2, FORCE_AFTER_MS = 700;
  const liveSet = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  const callsLine = () => engine().cloud ? `이번 세션 ${engine().label.split(' (')[0]} 호출 ${vs.calls}/${settings.maxCalls}회` : '브라우저 안 처리 · 호출 비용 없음';

  function startAuto() { auto.on = true; auto.token = runId; vs.stable = 0; vs.prevThumb = null; vs.sentThumb = null; vs.aimSince = 0; vs.best = null; clearTimeout(auto.timer); auto.timer = setTimeout(liveTick, 300); }
  function liveTick() {
    if (!auto.on || state !== 'scan' || !stream || auto.token !== runId) return;
    const v = c.querySelector('video');
    if (!v || v.readyState < 2 || !v.videoWidth) { auto.timer = setTimeout(liveTick, 300); return; }
    const r = cropRect(v, c.querySelector('.target')), t = grayThumb(v, r);
    if (t.span < 35) { vs.stable = 0; vs.prevThumb = t; if (!vs.inflight) liveSet('liveStatus', '<span class="loader"></span>글자가 보이지 않아요 · 가까이 비춰 주세요'); auto.timer = setTimeout(liveTick, 250); return; }
    const d = vs.prevThumb ? tdiff(t, vs.prevThumb) : 99; vs.prevThumb = t; vs.stable = d < STILL ? vs.stable + 1 : 0;
    // 손떨림이 계속돼도 크게 움직이는 중만 아니면, 같은 장면을 겨눈 지 FORCE_AFTER_MS 지나면 가장 덜 흔들린 프레임으로 읽음
    const now = Date.now();
    if (d >= MOVING || !vs.aimSince) { vs.aimSince = now; vs.best = null; }
    if (d < MOVING && (!vs.best || d < vs.best.d)) vs.best = { d, t };
    const changed = !vs.sentThumb || tdiff(t, vs.sentThumb) > CHANGED;
    const steady = vs.stable >= STABLE_FRAMES || (d < MOVING && now - vs.aimSince > FORCE_AFTER_MS);
    if (!vs.inflight) {
      if (!steady) liveSet('liveStatus', d >= MOVING ? '<span class="loader"></span>움직이는 중 · 간판에 맞춰 주세요' : '<span class="loader"></span>초점 맞추는 중 · 곧 읽어요');
      else if (!changed) liveSet('liveStatus', vs.lastStatus || '같은 화면이에요 · 다른 간판을 비춰 주세요');
    }
    if (steady && !vs.inflight && changed && now - vs.lastSentAt > 800) {
      vs.aimSince = now; vs.best = null;
      const eng = engine();
      if (eng.cloud && vs.calls >= settings.maxCalls) { auto.on = false; liveSet('liveStatus', '<b style="color:#8f2c24">호출 상한에 도달해 멈췄어요</b>'); liveSet('liveActions', '<button class="secondary" data-action="morecalls">상한 60회 늘리고 계속</button>'); return; }
      vs.inflight = true; vs.sentThumb = t; vs.lastSentAt = Date.now(); if (eng.cloud) vs.calls++;
      const my = runId, shot = prepare(eng, v, r), t0 = performance.now();
      const ac = new AbortController(); inflightAbort = ac;
      liveSet('liveStatus', `<span class="loader"></span>${esc(eng.label.split(' (')[0])}로 읽는 중`); liveSet('liveMeta', esc(callsLine()));
      eng.recognize(shot, settings, ac.signal).then((res) => {
        if (my !== runId) return; // 취소·뒤로가기 뒤에 도착한 결과는 버림
        vs.inflight = false; inflightAbort = null;
        const ms = Math.round(performance.now() - t0);
        liveSet('liveMeta', `${esc(callsLine())} · ${(ms / 1000).toFixed(1)}초${res.upstreamMs ? ` (CLOVA ${(res.upstreamMs / 1000).toFixed(1)}초 · 전송 ${((ms - res.upstreamMs) / 1000).toFixed(1)}초 · ${Math.round(res.bytes * 0.75 / 1024)}KB)` : ''}`);
        const m = M.match(res.text, DATA, {});
        addLog(res, m, ms, 'live');
        if (m.status === 'CANDIDATES') { setResult(res, shot, 'live', ms, m); stopCamera(); invalidate(); go('result'); return; }
        vs.lastStatus = m.status === 'NO_TEXT' ? '글자를 찾지 못했어요 · 거리나 각도를 바꿔 보세요' : '일치하는 대전역 시설이 없어요 · 다른 간판을 비춰 주세요';
        liveSet('liveStatus', esc(vs.lastStatus));
        liveSet('liveText', res.text ? `<p class="readtext" style="font-size:14px">${esc(res.text)}</p>` : '<p class="readtext empty">읽은 글자 없음</p>');
        cur.pendingNoMatch = { res, shot, ms };
        liveSet('liveActions', '<button class="textbtn" data-action="usepending" style="padding:10px 0">이 글자로 결과 보기 · 글자 수정</button>');
        auto.timer = setTimeout(liveTick, 200);
      }).catch((e) => {
        if (my !== runId || (e && e.code === 'ABORTED')) return;
        vs.inflight = false; inflightAbort = null; auto.on = false;
        liveSet('liveStatus', '<b style="color:#8f2c24">인식 요청 실패</b>');
        liveSet('liveText', `<p class="readtext empty" style="white-space:pre-wrap">${esc(errText(e))}</p>`);
        liveSet('liveActions', `${e.code === 'RATE_LIMIT' || e.code === 'TIMEOUT' || e.code === 'NETWORK' ? '<button class="secondary" data-action="autoretry">다시 시도</button>' : ''}<button class="textbtn" data-action="settings">엔진·키 설정 확인</button>`);
      });
    }
    auto.timer = setTimeout(liveTick, 200);
  }
  function errText(e) {
    if (!(e instanceof OcrError)) return '알 수 없는 오류: ' + (e && e.message || e);
    const head = { NO_KEY: '키 없음', NOT_CONFIGURED: '서버 미설정', NO_SERVER: '프록시 서버 없음', AUTH: '인증 실패', QUOTA: '호출 한도 초과', RATE_LIMIT: '호출 속도 제한', TIMEOUT: '시간 초과', NETWORK: '연결 실패', BAD_IMAGE: '이미지 문제', ENGINE: '엔진 오류' }[e.code] || e.code;
    return `[${head}] ${e.message}${e.retryAfterSec ? `\n${e.retryAfterSec}초 뒤 다시 시도할 수 있어요.` : ''}${e.detail ? `\n(${e.status || ''} ${String(e.detail).slice(0, 140)})` : ''}`;
  }

  function addLog(res, m, ms, source) {
    log.unshift({ at: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), engine: res.engine, source, text: (res.text || '').slice(0, 120), status: m.status, top: m.candidates.slice(0, 3).map((x) => x.id), ms });
    log = log.slice(0, 15); store.set('log', log);
  }
  function setResult(res, shot, source, ms, m) {
    cur.ocr = res; cur.source = source; cur.thumb = shot && shot.thumb || null; cur.ms = ms; cur.edited = false; cur.floors = new Set(); cur.chosen = null; cur.confirmed = null; cur.pendingNoMatch = null;
    cur.match = m || M.match(res.text, DATA, {});
  }
  function rematch() { cur.match = M.match(cur.ocr.text, DATA, { floors: [...cur.floors] }); }

  /* ---------- 카메라 ---------- */
  async function startCamera() {
    stopAll();
    const chk = await engine().check(settings);
    if (!chk.ok) { go('settings'); toast(chk.message); return; }
    if (!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { camError = 'getUserMedia 없음'; go('nocam'); return; }
    const my = runId;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (my !== runId) { s.getTracks().forEach((t) => t.stop()); return; } // 권한 창이 떠 있는 동안 취소한 경우
      stream = s; vs.lastStatus = ''; cur.pendingNoMatch = null; go('scan');
    } catch (e) {
      const n = (e && e.name) || 'error'; camError = n;
      go(window.self !== window.top || n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nocam' : 'denied');
    }
  }
  function attachVideo() { const v = c.querySelector('video'); if (!v || !stream) return; v.setAttribute('playsinline', ''); v.muted = true; v.srcObject = stream; const p = v.play(); if (p && p.catch) p.catch(() => {}); }

  /* ---------- 사진 (연속 선택 시 마지막 사진만 반영) ---------- */
  function loadImage(file) { return new Promise((res, rej) => { const url = URL.createObjectURL(file), img = new Image(); img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 열 수 없어요.')); }; img.src = url; }); }
  async function runPhoto(file) {
    stopAll();
    const eng = engine(), chk = await eng.check(settings);
    if (!chk.ok) { go('settings'); toast(chk.message); return; }
    const my = runId;
    let img; try { img = await loadImage(file); } catch (e) { toast(e.message); return; }
    if (my !== runId) return;
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight)), base = document.createElement('canvas');
    base.width = Math.round(img.naturalWidth * k); base.height = Math.round(img.naturalHeight * k); base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);
    const shot = prepare(eng, base, { x: 0, y: 0, w: base.width, h: base.height });
    if (eng.cloud) vs.calls++;
    const ac = new AbortController(); inflightAbort = ac; cur.busyLabel = `${eng.label.split(' (')[0]}로 사진 속 글자를 읽는 중`; go('busy');
    if (eng.id === 'tesseract') engines.tesseract.onProgress = (m) => { if (my === runId) liveSet('busyLabel', esc(m.status + (typeof m.progress === 'number' ? ' ' + Math.round(m.progress * 100) + '%' : ''))); };
    const t0 = performance.now();
    try {
      const res = await eng.recognize(shot, settings, ac.signal);
      if (my !== runId) return;
      inflightAbort = null; const ms = Math.round(performance.now() - t0), m = M.match(res.text, DATA, {});
      addLog(res, m, ms, 'photo'); setResult(res, shot, 'photo', ms, m); go('result');
    } catch (e) {
      if (my !== runId || (e && e.code === 'ABORTED')) return;
      inflightAbort = null; cur.error = e; go('ocrerror');
    }
  }
  async function runMock(text) { stopAll(); const res = await engines.mock.recognize(text); const m = M.match(res.text, DATA, {}); addLog(res, m, 0, 'mock'); setResult(res, null, 'mock', 0, m); go('result'); }

  /* ---------- 화면 ---------- */
  const stepOf = { intro: 0, denied: 0, nocam: 0, settings: 0, mock: 0, scan: 1, busy: 1, ocrerror: 1, result: 2, confirm: 3, confirmed: 3 };
  function engineBadge(eng) {
    if (eng === 'mock') return '<span class="badge mock">모의 OCR · 실제 인식 아님</span>';
    const e = engines[eng]; return `<span class="badge real">실제 OCR · ${esc(e ? e.label.split(' (')[0] : eng)}</span>`;
  }
  function transmitNote(engId) { const e = engines[engId]; return e ? `<p class="transmit">${e.cloud ? '<b>전송 안내</b> · ' : ''}${esc(e.transmit)}</p>` : ''; }
  const PHOTO = (cls, txt) => `<label for="photoInput" class="${cls} filebtn" role="button" tabindex="0">${txt}</label>`;
  const PICK = (cls, txt) => `<label for="pickInput" class="${cls} filebtn" role="button" tabindex="0">${txt}</label>`;
  function whyLabel(cd) {
    if (cd.how === 'fuzzy') return `비슷한 글자 ‘${esc(cd.matchedText)}’ → ‘${esc(cd.matchedTerm)}’ (일부 오인식 가능)`;
    if (cd.matchKind === 'alias') return `별칭 ‘${esc(cd.matchedTerm)}’ 일치`;
    if (cd.matchKind === 'namePart') return `이름 일부 ‘${esc(cd.matchedTerm)}’ 일치`;
    return '이름 일치';
  }

  function go(next) {
    if (next !== 'scan') stopCamera();
    state = next; c.scrollTop = 0;
    document.querySelectorAll('[data-step]').forEach((e, i) => e.classList.toggle('active', i === (stepOf[state] || 0)));
    $('#settingsBtn').classList.toggle('on', state === 'settings');
    c.innerHTML = VIEWS[state] ? VIEWS[state]() : '';
    if (state === 'scan') { attachVideo(); startAuto(); }
    if (state === 'settings') refreshClovaStatus();
  }

  const VIEWS = {
    intro: () => `<div class="pad"><span class="pill">주변 간판으로 위치 확인</span><h2>지금 어느 시설 근처에<br>계신지 찾아볼까요?</h2>
      <div class="checklist"><div class="checkline"><span class="number">1</span><span><b>먼저 안전한 곳에 멈춰 주세요.</b> 걸으면서 비추지 마세요.</span></div><div class="checkline"><span class="number">2</span>가까운 매장·시설 간판 글자를 화면 가운데에 맞춰 주세요.</div><div class="checkline"><span class="number">3</span>찾은 후보 중 지금 서 있는 곳 앞의 시설을 직접 골라 확인해요.</div></div>
      <button class="primary" data-action="camera">카메라로 비추기 · 자동 인식</button>
      ${PHOTO('secondary', '사진 찍어서 읽기')}<div style="height:8px"></div>${PICK('secondary', '앨범에서 사진 고르기')}
      <button class="textbtn" data-action="mock">글자 직접 입력 (모의 OCR · 테스트용)</button>
      <p class="transmit"><b>OCR 엔진: ${esc(engine().label)}</b><br>${esc(engine().transmit)}${settings.engine === 'vision' && !settings.apiKey ? '<br><b style="color:#8f2c24">Vision API 키가 없어요 · 설정에서 넣거나 다른 엔진을 고르세요</b>' : ''}</p></div>`,

    scan: () => `<div class="camera"><video autoplay playsinline muted></video><div class="camera-top"><span>카메라 켜짐 · ${esc(engine().label.split(' (')[0])}</span></div><div class="target"><span class="detected">간판 글자를 이 안에 맞춰 주세요</span></div><p class="camera-help">멈춰서 비추고 있으면 자동으로 읽어요</p></div>
      <div class="bottomsheet"><div class="handle"></div>${engineBadge(settings.engine)}
      <div class="progressrow" id="liveStatus" style="margin:12px 0 8px"><span class="loader"></span>카메라 준비 중</div>
      <div class="readbox" style="margin:0;border-color:#dce3f6"><h3>방금 읽은 글자 <small id="liveMeta">${esc(callsLine())}</small></h3><div id="liveText"><p class="readtext empty">간판을 비추고 있으면 자동으로 읽어요(손떨림 정도는 괜찮아요). 급하면 '지금 이 화면 읽기'를 누르세요. 대전역 시설과 일치하면 후보 화면으로 넘어가요.</p></div></div>
      <div id="liveActions" style="margin-top:8px"></div>
      <button class="primary" data-action="readnow" style="margin-top:8px">지금 이 화면 읽기</button>
      <button class="secondary" data-action="cancel" style="margin-top:8px">취소</button>${PHOTO('textbtn', '대신 사진 찍어서 읽기')}
      ${transmitNote(settings.engine)}</div>`,

    busy: () => `<div class="pad">${engineBadge(settings.engine)}<h2>글자를 읽고 있어요</h2><div class="progressrow"><div class="loader"></div><span id="busyLabel">${esc(cur.busyLabel || '')}</span></div>${transmitNote(settings.engine)}<button class="secondary" data-action="cancel" style="margin-top:20px">취소</button></div>`,

    ocrerror: () => { const e = cur.error; return `<div class="pad"><div class="errorart">${icon('alert', 36)}</div><h2 class="center">글자를 읽지 못했어요</h2><p class="sub" style="white-space:pre-wrap">${esc(errText(e))}</p>
      <div class="hint" style="margin-top:20px">${e && (e.code === 'NO_KEY' || e.code === 'AUTH' || e.code === 'NOT_CONFIGURED' || e.code === 'NO_SERVER') ? '설정에서 엔진과 키 상태를 확인해 주세요.' : e && (e.code === 'QUOTA' || e.code === 'RATE_LIMIT') ? '호출 한도에 걸렸어요. 잠시 뒤 다시 하거나 글자를 직접 입력해 매칭을 확인할 수 있어요.' : '다시 찍거나 다른 엔진으로 시도해 보세요.'}</div>
      ${PHOTO('primary', '다시 찍기')}<button class="textbtn" data-action="settings">엔진·키 설정</button><button class="textbtn" data-action="mock">글자 직접 입력</button><button class="textbtn" data-action="intro">처음으로</button></div>`; },

    result: () => {
      const m = cur.match, r = cur.ocr;
      const floorChips = FLOORS.map((f) => `<button class="chip ${cur.floors.has(f.floor) ? 'on' : ''}" data-floor="${esc(f.floor)}">${esc(f.label.split(' · ')[0])}</button>`).join('');
      let body = '';
      if (m.status === 'CANDIDATES') {
        const notes = [];
        if (m.allGeneric) notes.push('<div class="note warn">‘화장실’처럼 역 안 여러 곳에 있는 시설이에요. 글자만으로는 어느 곳인지 알 수 없어요. 아는 층을 고르거나 주변의 다른 간판을 함께 비춰 주세요.</div>');
        else if (m.duplicateName) notes.push('<div class="note warn">같은 이름의 시설이 여러 곳 있어요. ID를 합치지 않고 모두 보여드려요. 주변을 보고 맞는 곳을 골라 주세요.</div>');
        if (m.hiddenByFloor) notes.push(`<div class="note info">선택한 층이 아니어서 숨긴 후보 ${m.hiddenByFloor}곳이 있어요.</div>`);
        body = `<p class="sect">${m.candidates.length > 1 ? `시설 후보 ${m.candidates.length}곳 <small>지금 서 있는 곳 앞의 시설을 골라 주세요</small>` : '시설 후보 <small>맞는지 다음 화면에서 확인해요</small>'}</p>${notes.join('')}
          <div class="cands">${m.candidates.map((cd, i) => `<button class="cand" data-cand="${i}"><span class="placeicon">${icon('pin')}</span><span><b>${esc(cd.name)}</b><small>${esc(cd.floorLabel)}${cd.generic ? ' · 여러 곳에 있는 시설' : ''}</small><small class="why">${whyLabel(cd)}</small></span><span class="go">이 앞인가요?</span></button>`).join('')}</div>`;
      } else if (m.status === 'NO_MATCH_ON_FLOOR') {
        body = `<div class="note warn">고른 층에서는 일치하는 시설이 없어요. 다른 층(${esc(m.floorsOfHidden.join(', '))})에 후보 ${m.hiddenByFloor}곳이 있어요.</div><button class="secondary" data-action="clearfloors">층 선택 풀기</button>`;
      } else {
        const why = m.status === 'NO_TEXT' ? '읽은 글자가 없어요.' : m.reason === 'TOO_SHORT_OR_DIGITS' ? '숫자나 너무 짧은 글자만으로는 위치를 정하지 않아요.' : '대전역 시설 이름·별칭과 충분히 비슷한 글자가 없어요. 억지로 가장 비슷한 곳을 고르지 않아요.';
        body = `<div class="note bad"><b>일치하는 시설이 없어요.</b><br>${why}</div>`;
      }
      return `<div class="pad">${engineBadge(r.engine)}${cur.edited ? ' <span class="badge mock">글자 직접 수정함</span>' : ''}
        <div class="readbox"><h3>읽은 글자 <small>${r.engine === 'mock' ? '직접 입력' : (cur.source === 'photo' ? '사진' : '카메라 프레임') + ` · ${(cur.ms / 1000).toFixed(1)}초`}${r.confidence != null ? ` · OCR 신뢰도 ${r.confidence}% (위치 정확도 아님)` : ''}</small></h3>${r.text ? `<p class="readtext">${esc(r.text)}</p>` : '<p class="readtext empty">읽은 글자 없음</p>'}
          <div id="editBox"></div><button class="textbtn" data-action="edit" style="padding:10px 0 0;text-align:left">글자 수정해서 다시 맞춰보기</button></div>
        ${cur.thumb ? `<div class="shot"><img src="${cur.thumb}" alt="인식에 사용한 이미지"></div>` : ''}
        <p class="sect">알고 있는 층 <small>선택 안 해도 돼요 · 층을 센서로 알아내지 않아요</small></p><div class="chips">${floorChips}</div>
        ${body}
        <div style="margin-top:14px">${r.engine === 'mock' ? '<button class="secondary" data-action="mock">다른 글자 입력</button>' : '<button class="secondary" data-action="camera">다시 비추기</button>'}${PHOTO('textbtn', '사진 다시 찍기')}<button class="textbtn" data-action="intro">처음으로</button></div>
        ${r.engine !== 'mock' ? transmitNote(r.engine) : ''}</div>`;
    },

    confirm: () => { const cd = cur.chosen; return `<div class="pad"><span class="pill">마지막 확인</span><h2>‘${esc(cd.name)}’<br>바로 앞에 계신가요?</h2><p class="sub">${esc(cd.floorLabel)} · 시설 ID ${esc(cd.id)}</p>
      <div class="placecard" style="margin-top:18px"><span class="placeicon">${icon('pin')}</span><div><b>${esc(cd.name)}</b><small>${esc(cd.floorLabel)} · ${whyLabel(cd)}</small></div></div>
      <div class="note warn">간판이 보인다고 그 앞에 서 있는 건 아니에요. 멀리 보이는 간판이거나 맞은편이라면 ‘아니요’를 눌러 주세요.</div>
      <button class="primary" data-action="confirmyes">네, 이 시설 바로 앞이에요</button><button class="secondary" data-action="confirmno" style="margin-top:8px">아니요, 후보 다시 보기</button><button class="textbtn" data-action="camera">다른 간판 비추기</button></div>`; },

    confirmed: () => { const r = cur.confirmed; return `<div class="pad"><div class="successmark">${icon('check', 28)}</div><span class="pill">시설 근처 확인 · NEAR_FACILITY</span><h2>${esc(r.facilityName)} 근처로<br>기록했어요</h2>
      <table class="kv"><tr><th>결과 종류</th><td>시설 근처 (사용자 확인)</td></tr><tr><th>시설</th><td>${esc(r.facilityName)} · ${esc(r.facilityId)}</td></tr><tr><th>층</th><td>${esc(r.floorLabel)}${r.floorSource === 'USER_SELECTED' ? ' (사용자가 고른 층으로 좁힘)' : ' (시설 데이터 기준)'}</td></tr><tr><th>보행 노드</th><td class="no">${r.routeNodeId ? esc(r.routeNodeId) : '미연결 (routeNodeId 없음)'}</td></tr><tr><th>길안내</th><td class="no">${r.routeReady ? '가능' : '시작할 수 없어요 · 시설 앞 보행 노드 검증 필요'}</td></tr><tr><th>OCR</th><td>${r.ocrEngine === 'mock' ? '모의 입력' : esc(r.ocrEngine)}</td></tr><tr><th>데이터 기준</th><td>${esc(r.dataSourceDate)} 평면도 · 현행 재확인 필요</td></tr></table>
      <div class="note info">${esc(r.caution)}</div>
      <details class="json"><summary>개발자용 결과 JSON</summary><pre id="resultJson">${esc(JSON.stringify(r, null, 2))}</pre><button class="minibtn" data-action="copyjson">복사</button></details>
      <button class="primary" data-action="intro">처음으로</button><button class="textbtn" data-action="camera">다시 인식하기</button></div>`; },

    mock: () => `<div class="pad"><span class="badge mock">모의 OCR · 테스트용</span><h2 style="margin-top:12px">읽힌 글자를 직접 넣어<br>시설 매칭을 확인해요</h2><p class="sub">카메라·키 없이 매칭 로직만 시험해요. 결과 화면에도 ‘모의’로 표시돼요.</p>
      <label class="field"><span>OCR이 읽었다고 가정할 글자</span><textarea id="mockText" placeholder="예: 플 라 잉 스 콘&#10;FLYING SCONE"></textarea></label>
      <div class="samples">${['플 라 잉 스 콘\nFLYING SCONE', '플라잉스큰', '성심당', '디저트 39', '스토리웨이', '화장실', '39', '포카리스웨트'].map((s) => `<button data-sample="${esc(s)}">${esc(s.replace('\n', ' / '))}</button>`).join('')}</div>
      <button class="primary" data-action="runmock">매칭해 보기</button><button class="textbtn" data-action="intro">돌아가기</button></div>`,

    settings: () => `<div class="pad"><span class="pill">설정·테스트</span><h2 style="margin-top:10px">OCR 엔진</h2><p class="sub">엔진만 바뀌고, 시설 매칭 방식은 같아요.</p>
      ${['vision', 'clova', 'tesseract'].map((id) => { const e = engines[id]; return `<label class="engineopt" id="opt-${id}"><input type="radio" name="engine" value="${id}"${settings.engine === id ? ' checked' : ''}>${esc(e.label)}<small>${esc(e.transmit)}</small><small id="st-${id}">${id === 'vision' ? (settings.apiKey ? '이 기기에 테스트용 키 저장됨' : '키 없음') : id === 'clova' ? '서버 상태 확인 중…' : '추가 설정 없음'}</small></label>`; }).join('')}
      <label class="field"><span>Google Cloud Vision API 키 (테스트용)</span><input id="apikey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${settings.apiKey ? '저장됨 · 바꾸려면 새로 입력' : 'AIza로 시작하는 키'}"></label>
      <p class="footnote" style="text-align:left;margin:-8px 0 0">Vision 키는 이 기기 브라우저에만 저장돼요. 웹사이트 제한·API 제한을 건 테스트 키만 쓰세요. ${settings.apiKey ? '<button class="minibtn" data-action="clearkey">저장된 키 지우기</button>' : ''}<br>CLOVA Secret Key는 여기에 넣지 않아요. 서버 환경변수로만 설정해요.</p>
      <label class="field"><span>세션당 클라우드 호출 상한</span><input id="maxcalls" type="number" min="5" max="1000" step="5" value="${settings.maxCalls}"></label>
      <label class="check"><input type="checkbox" id="crop"${settings.crop ? ' checked' : ''}>카메라에서 흰 테두리 안만 읽기</label>
      <button class="primary" data-action="savesettings">저장</button><button class="textbtn" data-action="intro">처음으로</button>
      <p class="sect">최근 인식 기록 ${log.length ? '<button class="minibtn" data-action="copylog">복사</button> <button class="minibtn" data-action="clearlog">지우기</button>' : ''}</p>
      <div class="log">${log.length ? log.map((l) => `<div><em>${esc(l.status)}</em> · ${esc(l.at)} · ${l.engine === 'mock' ? '모의' : esc(l.engine)} · ${esc(l.source)}${l.ms ? ' · ' + (l.ms / 1000).toFixed(1) + '초' : ''}<br>읽음: ${esc(l.text || '(없음)')}${l.top.length ? '<br>후보: ' + esc(l.top.join(', ')) : ''}</div>`).join('') : '<div>아직 기록이 없어요.</div>'}</div></div>`,

    denied: () => `<div class="pad"><div class="errorart">${icon('camera', 36)}</div><h2 class="center">카메라를 쓸 수 없어요</h2><p class="sub center">카메라 사용을 허용한 뒤 다시 시도해 주세요.</p>
      <div class="hint" style="margin-top:24px"><b>아이폰 Safari</b><br>주소창의 <b>가가</b>(aA) → 웹사이트 설정 → 카메라 → <b>허용</b> 후 다시 켜기. 안 되면 새로고침해 주세요. 설정 앱 → Safari → 카메라도 확인해 주세요.<br><small>카메라 응답: ${esc(camError)}</small></div>
      <button class="primary" data-action="camera">카메라 다시 켜기</button>${PHOTO('textbtn', '카메라 대신 사진 찍어서 읽기')}<button class="textbtn" data-action="intro">돌아가기</button></div>`,

    nocam: () => `<div class="pad"><div class="errorart" style="background:#eef2ff;color:var(--blue)">${icon('camera', 36)}</div><h2 class="center">사진으로 글자를 읽을게요</h2><p class="sub center">이 화면에서는 실시간 카메라를 쓸 수 없어요.</p><div class="hint" style="margin-top:24px">글자가 가운데에 크게 오도록 가까이 찍어 주세요.<br><small>카메라 응답: ${esc(camError)}</small></div>
      ${PHOTO('primary', '사진 찍어서 읽기')}<button class="textbtn" data-action="camera">실시간 카메라 다시 시도</button><button class="textbtn" data-action="intro">돌아가기</button></div>`,
  };

  async function refreshClovaStatus() {
    const el = $('#st-clova'); if (!el) return;
    const chk = await engines.clova.check();
    if (state !== 'settings') return;
    const st = $('#st-clova'); if (!st) return;
    if (chk.ok) { const s = await engines.clova.status(); st.textContent = `서버 설정됨 · 분당 ${s.perMinute}회 · 하루 ${s.dailyLimit}회 (오늘 ${s.usedToday}회 사용)`; }
    else { st.textContent = chk.message; $('#opt-clova').classList.add('off'); }
  }

  function toast(text) { document.querySelector('.toast')?.remove(); const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text; document.querySelector('.phone').append(t); setTimeout(() => t.remove(), 5000); }

  /* ---------- 이벤트 ---------- */
  document.addEventListener('click', async (e) => {
    const fl = e.target.closest('[data-floor]');
    if (fl && state === 'result') { const f = fl.dataset.floor; cur.floors.has(f) ? cur.floors.delete(f) : cur.floors.add(f); rematch(); go('result'); return; }
    const cb = e.target.closest('[data-cand]');
    if (cb && state === 'result') { cur.chosen = cur.match.candidates[Number(cb.dataset.cand)]; go('confirm'); return; }
    const sm = e.target.closest('[data-sample]');
    if (sm) { const ta = $('#mockText'); if (ta) ta.value = sm.dataset.sample; return; }
    const a = e.target.closest('[data-action]'); if (!a) return;
    switch (a.dataset.action) {
      case 'camera': startCamera(); break;
      case 'cancel': stopAll(); go('intro'); toast('인식을 취소했어요.'); break;
      case 'intro': stopAll(); go('intro'); break;
      case 'settings': stopAll(); go('settings'); break;
      case 'mock': stopAll(); go('mock'); break;
      case 'runmock': { const t = ($('#mockText') || {}).value || ''; runMock(t); break; }
      case 'readnow': if (auto.on && !vs.inflight) { vs.stable = 99; vs.sentThumb = null; vs.lastSentAt = 0; clearTimeout(auto.timer); liveTick(); } break;
      case 'autoretry': liveSet('liveActions', ''); startAuto(); break;
      case 'morecalls': settings.maxCalls += 60; saveSettings(); liveSet('liveActions', ''); startAuto(); break;
      case 'usepending': if (cur.pendingNoMatch) { const p = cur.pendingNoMatch; setResult(p.res, p.shot, 'live', p.ms); stopAll(); go('result'); } break;
      case 'edit': { const box = $('#editBox'); if (box && !box.innerHTML) box.innerHTML = `<div class="edit"><textarea id="editText">${esc(cur.ocr.text)}</textarea><button class="secondary" data-action="applyedit" style="margin-top:6px">수정한 글자로 다시 맞춰보기</button></div>`; break; }
      case 'applyedit': { const t = ($('#editText') || {}).value || ''; cur.ocr = { ...cur.ocr, text: t.trim() }; cur.edited = true; cur.chosen = null; rematch(); go('result'); break; }
      case 'clearfloors': cur.floors.clear(); rematch(); go('result'); break;
      case 'confirmyes': cur.confirmed = M.confirmNearFacility(cur.chosen, DATA, { engine: cur.ocr.engine, text: cur.ocr.text, floorChosenByUser: cur.floors.size > 0 }); store.set('lastConfirmed', cur.confirmed); go('confirmed'); break;
      case 'confirmno': cur.chosen = null; go('result'); break;
      case 'copyjson': navigator.clipboard?.writeText(JSON.stringify(cur.confirmed, null, 2)).then(() => toast('복사했어요.'), () => toast('복사가 막혔어요. 길게 눌러 선택해 주세요.')); break;
      case 'savesettings': {
        const en = document.querySelector('input[name=engine]:checked'), ak = $('#apikey'), mc = $('#maxcalls'), cr = $('#crop');
        if (en) settings.engine = en.value; if (ak && ak.value.trim()) settings.apiKey = ak.value.trim();
        if (mc) { const n = parseInt(mc.value, 10); if (n > 0) settings.maxCalls = Math.min(1000, n); } if (cr) settings.crop = cr.checked;
        saveSettings(); const chk = await engine().check(settings); toast(chk.ok ? '저장했어요.' : '저장했어요. ' + chk.message); go('settings'); break;
      }
      case 'clearkey': settings.apiKey = ''; saveSettings(); toast('이 기기에 저장된 Vision 키를 지웠어요.'); go('settings'); break;
      case 'copylog': navigator.clipboard?.writeText(log.map((l) => `[${l.at}] ${l.engine}/${l.source} ${l.status} ${l.top.join(',')} 읽음:${(l.text || '').replace(/\n/g, ' / ')}`).join('\n')).then(() => toast('복사했어요.'), () => toast('복사가 막혔어요.')); break;
      case 'clearlog': log = []; store.set('log', log); go('settings'); break;
    }
  });
  document.addEventListener('keydown', (e) => { const l = e.target.closest && e.target.closest('label[for]'); if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); l.click(); } });
  for (const id of ['photoInput', 'pickInput']) $('#' + id).addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) runPhoto(f); });
  $('#backButton').innerHTML = icon('back');
  $('#backButton').onclick = () => { stopAll(); go(state === 'confirm' ? 'result' : state === 'confirmed' || state === 'intro' ? 'intro' : 'intro'); };
  window.addEventListener('pagehide', stopAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stopAll(); if (state === 'scan') go('intro'); } });
  go('intro');
  window.__camlocReady = true;
})();

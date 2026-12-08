/* eslint-disable */
/*
 * 대전역 시설명 매칭 모듈 (OCR 엔진과 무관)
 * 입력: OCR이 읽은 글자(text) + 시설 데이터
 * 출력: 시설 후보 목록. 위치(좌표)를 만들지 않는다.
 *
 * 규칙
 *  - 띄어쓰기·특수문자·대소문자 정규화, 한글/영문 별칭 사용
 *  - 한글은 자모 단위로 비교해 일부 글자 오인식(예: 플라잉스큰)을 허용
 *  - 숫자만, 너무 짧은 글자로는 후보를 만들지 않음 (예: "39", "KTX")
 *  - 2~3글자 영문(WC 등)은 한 줄 전체가 그 단어일 때만 인정
 *  - 기준(유사도 0.8) 미달이면 결과 없음. 무관한 간판을 억지로 1등으로 만들지 않음
 *  - 같은 별칭을 가진 시설(스토리웨이, 화장실)은 ID를 합치지 않고 모두 후보로 반환
 *  - 층 필터는 사용자가 아는 층을 고른 경우에만 적용 (센서로 층을 알아내지 않음)
 *  - 최종 결과는 사용자가 확인한 NEAR_FACILITY 뿐. routeNodeId가 없으면 길안내 불가
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.CamMatcher = m;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const THRESHOLD = 0.8;          // 자모 유사도 기준
  const KEEP_WITHIN = 0.12;       // 1등과 이 차이 안의 후보만 함께 보여줌
  const GENERIC = new Set(['화장실', 'wc', 'toilet', '매표소', '매표안내', '표사는곳', '물품보관함', '자동발매기', '안내부스', '여행센터', '편의점', '유실물센터']);

  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
  const countHangul = (s) => (s.match(/[가-힣]/g) || []).length;
  const countLatin = (s) => (s.match(/[a-z]/g) || []).length;

  function jamo(s) {
    const out = [];
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (c >= 0xac00 && c <= 0xd7a3) {
        const i = c - 0xac00;
        out.push('c' + Math.floor(i / 588), 'v' + Math.floor((i % 588) / 28));
        if (i % 28) out.push('t' + (i % 28));
      } else out.push(ch);
    }
    return out;
  }
  function lev(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const jamoSim = (a, b) => { const ja = jamo(a), jb = jamo(b); return 1 - lev(ja, jb) / Math.max(ja.length, jb.length, 1); };

  /* 검색어로 쓸 수 있는지: 숫자만 X, 한글 2자 이상 또는 영문 2자 이상 */
  function usable(n) {
    if (!n || /^\d+$/.test(n)) return false;
    return countHangul(n) >= 2 || countLatin(n) >= 2;
  }
  /* 2~3글자 영문(한글 없음)은 한 줄 전체 일치만 인정 */
  const lineOnly = (n) => countHangul(n) === 0 && n.length <= 3;
  /* 오인식 허용(유사 비교)은 한글 3자 이상 또는 영문 5자 이상인 검색어만 */
  const fuzzyOk = (n) => countHangul(n) >= 3 || countLatin(n) >= 5;

  function termsOf(f) {
    const list = [{ raw: f.name, kind: 'name' }];
    const parts = f.name.split(/[·•]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) parts.forEach((p) => { if (countHangul(norm(p)) >= 3 || countLatin(norm(p)) >= 4) list.push({ raw: p, kind: 'namePart' }); });
    (f.aliases || []).forEach((a) => list.push({ raw: a, kind: 'alias' }));
    const seen = new Set();
    return list.map((t) => ({ ...t, n: norm(t.raw) })).filter((t) => {
      if (!usable(t.n) || seen.has(t.n)) return false;
      seen.add(t.n); return true;
    }).map((t) => ({ ...t, generic: GENERIC.has(t.n) }));
  }

  function prepText(text) {
    const lines = String(text == null ? '' : text).split(/\r?\n/).map(norm).filter(Boolean);
    const joined = lines.join('');
    const spans = lines.length > 1 ? lines.concat([joined]) : lines;
    return { lines, joined, spans };
  }

  function scoreTerm(t, txt) {
    if (lineOnly(t.n)) return txt.lines.includes(t.n) ? { sim: 1, how: 'exact', matched: t.n } : null;
    if (txt.joined.includes(t.n)) return { sim: 1, how: 'exact', matched: t.n };
    if (!fuzzyOk(t.n)) return null;
    const L = [...t.n].length;
    let best = null;
    for (const span of txt.spans) {
      const chars = [...span];
      for (let len = Math.max(2, L - 1); len <= L + 1; len++) {
        for (let i = 0; i + len <= chars.length; i++) {
          const w = chars.slice(i, i + len).join('');
          const s = jamoSim(t.n, w);
          if (!best || s > best.sim) best = { sim: s, how: 'fuzzy', matched: w };
        }
      }
    }
    return best && best.sim >= THRESHOLD ? { ...best, sim: Math.round(best.sim * 1000) / 1000 } : null;
  }

  const prepared = new WeakMap();
  function index(data) {
    if (!prepared.has(data)) prepared.set(data, data.facilities.map((f) => ({ f, terms: termsOf(f) })));
    return prepared.get(data);
  }

  /**
   * @param {string} text OCR 결과 원문
   * @param {object} data facilities.json 내용
   * @param {{floors?: string[]}} opts floors: 사용자가 고른 층 (예: ['3F'])
   */
  function match(text, data, opts) {
    opts = opts || {};
    const floors = (opts.floors || []).filter(Boolean);
    const txt = prepText(text);
    const base = { query: String(text == null ? '' : text), normalized: txt.joined, floorFilter: floors, sourceDate: data.sourceDate, stationId: data.stationId };
    if (!txt.joined) return { ...base, status: 'NO_TEXT', candidates: [], hiddenByFloor: 0 };
    if (!usable(txt.joined)) return { ...base, status: 'NO_MATCH', reason: 'TOO_SHORT_OR_DIGITS', candidates: [], hiddenByFloor: 0 };

    let found = [];
    for (const { f, terms } of index(data)) {
      let best = null;
      for (const t of terms) {
        const r = scoreTerm(t, txt);
        if (!r) continue;
        const cand = { term: t, ...r, spec: t.n.length };
        if (!best || cand.sim > best.sim || (cand.sim === best.sim && cand.spec > best.spec)) best = cand;
      }
      if (best) found.push({
        id: f.id, name: f.name, floor: f.floor, floorLabel: f.floorLabel, routeNodeId: f.routeNodeId,
        matchKind: best.term.kind, how: best.how, matchedTerm: best.term.raw, matchedText: best.matched,
        similarity: best.sim, generic: best.term.generic, _spec: best.spec,
      });
    }
    if (found.length) {
      const top = Math.max(...found.map((c) => c.similarity));
      found = found.filter((c) => c.similarity >= top - KEEP_WITHIN);
    }
    found.sort((a, b) => b.similarity - a.similarity || (a.generic - b.generic) || b._spec - a._spec || a.id.localeCompare(b.id));
    found.forEach((c) => delete c._spec);

    const shown = floors.length ? found.filter((c) => floors.includes(c.floor)) : found;
    const hiddenByFloor = found.length - shown.length;
    if (!found.length) return { ...base, status: 'NO_MATCH', reason: 'BELOW_THRESHOLD', candidates: [], hiddenByFloor: 0 };
    if (!shown.length) return { ...base, status: 'NO_MATCH_ON_FLOOR', candidates: [], hiddenByFloor, floorsOfHidden: [...new Set(found.map((c) => c.floor))] };
    const sameNameGroups = shown.length > 1 && new Set(shown.map((c) => norm(c.matchedTerm))).size < shown.length;
    return {
      ...base, status: 'CANDIDATES', candidates: shown, hiddenByFloor,
      multiple: shown.length > 1, duplicateName: sameNameGroups, allGeneric: shown.every((c) => c.generic),
      floors: [...new Set(shown.map((c) => c.floor))],
      needsUserConfirm: true,
    };
  }

  /* 사용자가 "이 시설 앞이에요"를 누른 뒤에만 만드는 결과. 좌표 없음. */
  function confirmNearFacility(candidate, data, meta) {
    const f = data.facilities.find((x) => x.id === candidate.id);
    if (!f) throw new Error('unknown facility id: ' + candidate.id);
    return {
      kind: 'NEAR_FACILITY',
      stationId: data.stationId,
      facilityId: f.id,
      facilityName: f.name,
      floor: f.floor,
      floorLabel: f.floorLabel,
      routeNodeId: f.routeNodeId,
      routeReady: f.routeNodeId != null,
      confirmedByUser: true,
      floorSource: meta && meta.floorChosenByUser ? 'USER_SELECTED' : 'FACILITY_DATA',
      ocrEngine: meta && meta.engine || null,
      readText: meta && meta.text || null,
      dataSourceDate: data.sourceDate,
      confirmedAt: new Date().toISOString(),
      caution: '사진 속 간판과 촬영자의 위치는 같지 않습니다. 정확한 현재 좌표가 아니라 사용자가 확인한 시설 근처 후보입니다.',
    };
  }

  function allFloors(data) {
    const m = new Map();
    data.facilities.forEach((f) => { if (!m.has(f.floor)) m.set(f.floor, f.floorLabel); });
    return [...m.entries()].map(([floor, label]) => ({ floor, label })).sort((a, b) => a.floor.localeCompare(b.floor));
  }

  return { match, confirmNearFacility, allFloors, normalize: norm, jamoSimilarity: jamoSim, THRESHOLD };
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const M = require('../src/matcher.js');
const data = JSON.parse(readFileSync(new URL('../src/facilities.json', import.meta.url), 'utf8'));
const ids = (r) => r.candidates.map((c) => c.id);

test('데이터 37곳, 좌표·routeNodeId 없음', () => {
  assert.equal(data.facilities.length, 37);
  for (const f of data.facilities) { assert.equal(f.routeNodeId, null); assert.ok(!('x' in f) && !('lat' in f)); }
});

test('띄어 쓴 한글 + 영문 별칭: 플 라 잉 스 콘 / FLYING SCONE', () => {
  const r = M.match('플 라 잉 스 콘\nFLYING SCONE', data);
  assert.equal(r.status, 'CANDIDATES');
  assert.deepEqual(ids(r), ['3F-26']);
  assert.equal(r.candidates[0].how, 'exact');
});

test('영문만: FLYING SCONE', () => {
  const r = M.match('FLYING SCONE', data);
  assert.deepEqual(ids(r), ['3F-26']);
  assert.equal(r.candidates[0].matchKind, 'alias');
});

test('일부 오인식: 플라잉스큰 → 플라잉스콘 (유사 일치)', () => {
  const r = M.match('플라잉스큰', data);
  assert.deepEqual(ids(r), ['3F-26']);
  assert.equal(r.candidates[0].how, 'fuzzy');
  assert.ok(r.candidates[0].similarity >= 0.8 && r.candidates[0].similarity < 1);
});

test('성심당 → 2F-1 (별칭)', () => {
  const r = M.match('성심당', data);
  assert.deepEqual(ids(r), ['2F-1']);
  assert.equal(r.candidates[0].floor, '2F');
});

test('디저트 39 → 2F-2, "39"만으로는 결과 없음', () => {
  assert.deepEqual(ids(M.match('디저트 39', data)), ['2F-2']);
  assert.deepEqual(ids(M.match('DESSERT 39', data)), ['2F-2']);
  const only = M.match('39', data);
  assert.equal(only.status, 'NO_MATCH');
  assert.equal(only.reason, 'TOO_SHORT_OR_DIGITS');
});

test('스토리웨이: ID를 합치지 않고 2개 후보', () => {
  const r = M.match('STORYWAY 스토리웨이', data);
  assert.deepEqual(ids(r).sort(), ['3F-storyway-cafe', '3F-storyway-west']);
  assert.equal(r.multiple, true);
  assert.equal(r.duplicateName, true);
  assert.equal(r.needsUserConfirm, true);
});

test('스토리웨이 카페: 카페가 1순위, 편의점도 후보로 남음', () => {
  const r = M.match('스토리웨이 카페', data);
  assert.equal(ids(r)[0], '3F-storyway-cafe');
  assert.ok(ids(r).includes('3F-storyway-west'));
});

test('화장실: 7개 후보(1·3·4층), 일반 시설명 표시', () => {
  const r = M.match('화장실', data);
  assert.deepEqual(ids(r).sort(), ['1F-wc', '3F-29', '3F-30', '3F-31', '3F-wcS', '4F-1', '4F-2'].sort());
  assert.equal(r.allGeneric, true);
  assert.deepEqual(r.floors.sort(), ['1F', '3F', '4F']);
});

test('층 조건: 화장실 + 사용자가 3층 선택 → 3층 4곳만', () => {
  const r = M.match('화장실', data, { floors: ['3F'] });
  assert.deepEqual(ids(r).sort(), ['3F-29', '3F-30', '3F-31', '3F-wcS']);
  assert.equal(r.hiddenByFloor, 3);
});

test('층 조건: 스토리웨이 + 4층 → 해당 층 결과 없음(숨겨진 후보 수 안내)', () => {
  const r = M.match('스토리웨이', data, { floors: ['4F'] });
  assert.equal(r.status, 'NO_MATCH_ON_FLOOR');
  assert.equal(r.hiddenByFloor, 2);
  assert.deepEqual(r.floorsOfHidden, ['3F']);
});

test('WC는 한 줄 전체일 때만, 단어 일부(WCDMA)는 무시', () => {
  assert.equal(M.match('WC', data).status, 'CANDIDATES');
  assert.equal(M.match('WCDMA', data).status, 'NO_MATCH');
});

test('무관한 글자·일반어는 결과 없음', () => {
  for (const t of ['포카리스웨트\nPOCARI SWEAT', '새우깡', '대전역', 'KTX', '여자', '출구 3', 'EXIT']) {
    assert.equal(M.match(t, data).status, 'NO_MATCH', t);
  }
});

test('빈 결과', () => {
  assert.equal(M.match('', data).status, 'NO_TEXT');
  assert.equal(M.match('  \n ', data).status, 'NO_TEXT');
  assert.equal(M.match(null, data).status, 'NO_TEXT');
});

test('간판 여러 개가 함께 찍힘: 구체 시설이 일반 시설보다 먼저', () => {
  const r = M.match('화장실 →\n던킨도넛 DUNKIN', data);
  assert.equal(r.candidates[0].id, '4F-4');
  assert.ok(ids(r).includes('4F-1'));
});

test('이름 일부(겐로쿠우동 · 호두과자)', () => {
  assert.deepEqual(ids(M.match('겐로쿠우동', data)), ['1F-genroku']);
  assert.deepEqual(ids(M.match('호두과자', data)), ['1F-genroku']);
});

test('확인 결과는 NEAR_FACILITY, 좌표 없음, 길안내 불가 표시', () => {
  const c = M.match('플라잉스콘', data).candidates[0];
  const r = M.confirmNearFacility(c, data, { engine: 'mock', text: '플라잉스콘' });
  assert.equal(r.kind, 'NEAR_FACILITY');
  assert.equal(r.routeNodeId, null);
  assert.equal(r.routeReady, false);
  assert.equal(r.confirmedByUser, true);
  for (const k of ['x', 'y', 'lat', 'lng', 'coordinates']) assert.ok(!(k in r));
});

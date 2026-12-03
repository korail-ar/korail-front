/* CLOVA 프록시 모의 계약 테스트 (실제 CLOVA는 호출하지 않음) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createClovaHandler } from '../server/clova-adapter.mjs';
import { createServer } from '../server/server.mjs';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]).toString('base64');
const ENV = { CLOVA_OCR_INVOKE_URL: 'https://example.invalid/custom/v1/1/abc/general', CLOVA_OCR_SECRET: 'S3CRET-test-only' };
const ok = (fields) => ({ ok: true, status: 200, json: async () => ({ version: 'V2', images: [{ inferResult: 'SUCCESS', fields }] }) });
const fail = (status, code) => ({ ok: false, status, json: async () => ({ code, message: 'x' }) });

test('미설정: 503 NOT_CONFIGURED, CLOVA 호출 안 함', async () => {
  let called = 0;
  const h = createClovaHandler({ env: {}, fetchImpl: async () => { called++; } });
  const r = await h.handle({ input: { image: JPG, format: 'jpg' } });
  assert.equal(r.status, 503); assert.equal(r.body.error, 'NOT_CONFIGURED'); assert.equal(called, 0);
  assert.equal(h.status().configured, false);
});

test('정상: Secret은 헤더로만 전송, 응답 텍스트 줄바꿈·신뢰도', async () => {
  let seen;
  const h = createClovaHandler({ env: ENV, fetchImpl: async (url, opt) => { seen = { url, opt, body: JSON.parse(opt.body) }; return ok([
    { inferText: '플라잉스콘', inferConfidence: 0.99, lineBreak: true },
    { inferText: 'FLYING', inferConfidence: 0.97, lineBreak: false },
    { inferText: 'SCONE', inferConfidence: 0.95, lineBreak: true }]); } });
  const r = await h.handle({ ip: '1.1.1.1', input: { image: JPG, format: 'jpg' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.text, '플라잉스콘\nFLYING SCONE');
  assert.equal(r.body.confidence, 97);
  assert.equal(seen.opt.headers['X-OCR-SECRET'], ENV.CLOVA_OCR_SECRET);
  assert.equal(seen.body.version, 'V2'); assert.equal(seen.body.images[0].format, 'jpg'); assert.equal(seen.body.images.length, 1);
  assert.ok(seen.body.requestId && typeof seen.body.timestamp === 'number');
  assert.ok(!JSON.stringify(r.body).includes(ENV.CLOVA_OCR_SECRET));
  assert.ok(!JSON.stringify(h.config).includes(ENV.CLOVA_OCR_SECRET));
});

test('형식·크기·시그니처 검사 (CLOVA 호출 전 거부)', async () => {
  let called = 0;
  const h = createClovaHandler({ env: { ...ENV, CLOVA_MAX_IMAGE_BYTES: '100' }, fetchImpl: async () => { called++; return ok([]); } });
  assert.equal((await h.handle({ input: { image: JPG, format: 'gif' } })).body.error, 'UNSUPPORTED_FORMAT');
  assert.equal((await h.handle({ input: { image: PNG, format: 'jpg' } })).body.error, 'FORMAT_MISMATCH');
  assert.equal((await h.handle({ input: { image: '***', format: 'jpg' } })).body.error, 'BAD_IMAGE');
  assert.equal((await h.handle({ input: { image: 'A'.repeat(400), format: 'jpg' } })).status, 413);
  assert.equal((await h.handle({ input: { image: PNG, format: 'png' } })).status, 200);
  assert.equal(called, 1);
});

test('잘못된 키(401/0002) → AUTH_FAILED', async () => {
  const h = createClovaHandler({ env: ENV, fetchImpl: async () => fail(401, '0002') });
  const r = await h.handle({ input: { image: JPG, format: 'jpg' } });
  assert.equal(r.body.error, 'AUTH_FAILED'); assert.equal(r.body.upstreamCode, '0002');
});

test('CLOVA 한도(0023)·속도 제한(0025)·HTTP 429 구분', async () => {
  for (const [res, want, st] of [[fail(400, '0023'), 'UPSTREAM_QUOTA', 429], [fail(400, '0025'), 'UPSTREAM_RATE_LIMIT', 429], [fail(429, ''), 'UPSTREAM_RATE_LIMIT', 429], [fail(400, '0001'), 'BAD_INVOKE_URL', 502], [fail(500, '0501'), 'UPSTREAM_ERROR', 502]]) {
    const h = createClovaHandler({ env: ENV, fetchImpl: async () => res });
    const r = await h.handle({ input: { image: JPG, format: 'jpg' } });
    assert.equal(r.body.error, want); assert.equal(r.status, st);
  }
});

test('인식 실패 응답(inferResult FAILURE)', async () => {
  const h = createClovaHandler({ env: ENV, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ images: [{ inferResult: 'FAILURE' }] }) }) });
  assert.equal((await h.handle({ input: { image: JPG, format: 'jpg' } })).body.error, 'OCR_FAILED');
});

test('타임아웃 → 504', async () => {
  const h = createClovaHandler({ env: { ...ENV, CLOVA_TIMEOUT_MS: '50' }, fetchImpl: (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))) });
  const r = await h.handle({ input: { image: JPG, format: 'jpg' } });
  assert.equal(r.status, 504); assert.equal(r.body.error, 'TIMEOUT');
});

test('로컬 호출 제한: IP별 분당, 하루 전체', async () => {
  let t = 1_800_000_000_000; let calls = 0;
  const h = createClovaHandler({ env: { ...ENV, CLOVA_RATE_PER_MINUTE: '2', CLOVA_DAILY_LIMIT: '3' }, now: () => t, fetchImpl: async () => { calls++; return ok([]); } });
  const call = (ip) => h.handle({ ip, input: { image: JPG, format: 'jpg' } });
  assert.equal((await call('a')).status, 200);
  assert.equal((await call('a')).status, 200);
  const third = await call('a');
  assert.equal(third.body.error, 'LOCAL_RATE_LIMIT'); assert.ok(third.body.retryAfterSec > 0);
  assert.equal((await call('b')).status, 200);
  assert.equal((await call('c')).body.error, 'LOCAL_DAILY_LIMIT');
  t += 61e3;
  assert.equal((await call('a')).body.error, 'LOCAL_DAILY_LIMIT');
  assert.equal(calls, 3);
});

test('허용되지 않은 Origin 거부', async () => {
  const h = createClovaHandler({ env: { ...ENV, ALLOWED_ORIGINS: 'https://ok.example' }, fetchImpl: async () => ok([]) });
  assert.equal((await h.handle({ origin: 'https://evil.example', input: { image: JPG, format: 'jpg' } })).body.error, 'ORIGIN_NOT_ALLOWED');
  assert.equal((await h.handle({ origin: 'https://ok.example', input: { image: JPG, format: 'jpg' } })).status, 200);
});

test('공개 주소에서 한도·Origin 없이 CLOVA 프록시 시작 거부', () => {
  assert.throws(() => createServer({ env: { ...ENV, HOST: '0.0.0.0' } }), /ALLOWED_ORIGINS/);
  assert.doesNotThrow(() => createServer({ env: { ...ENV, HOST: '0.0.0.0', ALLOWED_ORIGINS: 'https://a.example', CLOVA_DAILY_LIMIT: '50' } }));
  assert.doesNotThrow(() => createServer({ env: { HOST: '0.0.0.0' } }));
});

test('서버 통합: 가짜 CLOVA 서버로 실제 HTTP 왕복 (X-OCR-SECRET 수신 확인)', async () => {
  let gotSecret = null;
  const fake = http.createServer((req, res) => { gotSecret = req.headers['x-ocr-secret']; let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ images: [{ inferResult: 'SUCCESS', fields: [{ inferText: '성심당', inferConfidence: 0.9, lineBreak: true }] }] })); }); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const env = { CLOVA_OCR_INVOKE_URL: `http://127.0.0.1:${fake.address().port}/general`, CLOVA_OCR_SECRET: 'S3CRET-int', PORT: '0' };
  const { server } = createServer({ env });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const st = await (await fetch(base + '/api/ocr/status')).json();
    assert.equal(st.clova.configured, true); assert.ok(!JSON.stringify(st).includes('S3CRET'));
    const r = await fetch(base + '/api/ocr/clova', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: JPG, format: 'jpg' }) });
    const j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.text, '성심당'); assert.equal(gotSecret, 'S3CRET-int');
    const big = await fetch(base + '/api/ocr/clova', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(7 * 1024 * 1024) });
    assert.equal(big.status, 413);
    const idx = await fetch(base + '/');
    assert.equal(idx.status, 200);
    const trav = await fetch(base + '/../server/clova-adapter.mjs');
    assert.notEqual(trav.status, 200);
  } finally { server.close(); fake.close(); }
});

test('서버 통합: 키 없이 실행하면 status=미설정, 호출=503', async () => {
  const { server } = createServer({ env: { PORT: '0' } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await (await fetch(base + '/api/ocr/status')).json()).clova.configured, false);
    const r = await fetch(base + '/api/ocr/clova', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: JPG, format: 'jpg' }) });
    assert.equal(r.status, 503); assert.equal((await r.json()).error, 'NOT_CONFIGURED');
  } finally { server.close(); }
});

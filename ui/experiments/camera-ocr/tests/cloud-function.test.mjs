import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
const require = createRequire(import.meta.url);
const fn = require('../cloud-function/index.js');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]).toString('base64');

function fakeClova(handler) {
  return new Promise((r) => { const s = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => handler(req, JSON.parse(b), res)); }).listen(0, () => r(s)); });
}
const base = (url) => ({ CLOVA_OCR_INVOKE_URL: url, CLOVA_OCR_SECRET: 'sek', ALLOWED_ORIGINS: 'https://site.example', CLOVA_DAILY_LIMIT: 30 });

test('GET은 상태(시크릿 노출 없음)', async () => {
  const r = await fn.main({ ...base('http://x'), __ow_method: 'get', __ow_headers: { origin: 'https://site.example' } });
  assert.equal(r.statusCode, 200); assert.equal(r.body.clova.configured, true);
  assert.ok(!JSON.stringify(r).includes('sek')); assert.equal(r.headers['Access-Control-Allow-Origin'], 'https://site.example');
});
test('OPTIONS는 204', async () => { assert.equal((await fn.main({ __ow_method: 'options' })).statusCode, 204); });
test('base64 본문(text/plain) → CLOVA 호출, 시크릿 헤더, 결과 텍스트', async () => {
  let seen;
  const s = await fakeClova((req, body, res) => { seen = { secret: req.headers['x-ocr-secret'], fmt: body.images[0].format }; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ images: [{ inferResult: 'SUCCESS', fields: [{ inferText: 'FLYING', inferConfidence: 0.99 }, { inferText: 'SCONE', inferConfidence: 0.98, lineBreak: true }] }] })); });
  const url = `http://127.0.0.1:${s.address().port}/general`;
  const raw = Buffer.from(JSON.stringify({ image: JPG, format: 'jpg' })).toString('base64');
  const r = await fn.main({ ...base(url), __ow_method: 'post', __ow_headers: { origin: 'https://site.example', 'content-type': 'text/plain' }, __ow_body: raw });
  s.close();
  assert.equal(r.statusCode, 200); assert.equal(r.body.text, 'FLYING SCONE'); assert.equal(seen.secret, 'sek'); assert.equal(seen.fmt, 'jpg');
  assert.equal(typeof r.body.upstreamMs, 'number');
});
test('JSON이 파라미터로 풀려 와도 처리 · 다른 출처는 403', async () => {
  const r = await fn.main({ ...base('http://127.0.0.1:9/x'), image: JPG, format: 'jpg', __ow_headers: { origin: 'https://evil.example' } });
  assert.equal(r.statusCode, 403);
});
test('인증 실패 구분', async () => {
  const s = await fakeClova((req, body, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ code: '0002' })); });
  const r = await fn.main({ ...base(`http://127.0.0.1:${s.address().port}/g`), __ow_method: 'post', __ow_headers: { origin: 'https://site.example' }, __ow_body: JSON.stringify({ image: JPG, format: 'jpg' }) });
  s.close(); assert.equal(r.body.error, 'AUTH_FAILED');
});
test('미설정이면 503', async () => {
  const r = await fn.main({ __ow_method: 'post', __ow_body: JSON.stringify({ image: JPG, format: 'jpg' }) });
  assert.equal(r.statusCode, 503);
});

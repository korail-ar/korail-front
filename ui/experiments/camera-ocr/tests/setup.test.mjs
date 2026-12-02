import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server/server.mjs';

const TOKEN = 'tok_0123456789abcdefXYZ';
async function up(env) {
  let saved = 0;
  const { server } = createServer({ env, onSecretSaved: () => saved++ });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close(), saved: () => saved };
}
test('설정 페이지: 토큰 필요 · 저장 · 파일 600 · 응답에 키 없음', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cl-')); const file = join(dir, 'secret');
  const s = await up({ SETUP_TOKEN: TOKEN, CLOVA_OCR_SECRET_FILE: file, CLOVA_OCR_INVOKE_URL: 'https://x/general' });
  assert.equal((await fetch(`${s.base}/setup?token=wrongwrongwrongwrong`)).status, 403);
  const g = await fetch(`${s.base}/setup?token=${TOKEN}`); assert.equal(g.status, 200); assert.match(await g.text(), /키 없음/);
  const bad = await fetch(`${s.base}/setup`, { method: 'POST', body: new URLSearchParams({ token: TOKEN, secret: 'rm -rf / ; hi' }) });
  assert.equal(bad.status, 400);
  const SECRET = 'Qkl3ZXhhbXBsZVNlY3JldEtleTEyMzQ1Ng==';
  const ok = await fetch(`${s.base}/setup`, { method: 'POST', body: new URLSearchParams({ token: TOKEN, secret: SECRET }) });
  const html = await ok.text();
  assert.equal(ok.status, 200); assert.ok(!html.includes(SECRET)); assert.equal(s.saved(), 1);
  assert.equal(readFileSync(file, 'utf8'), SECRET); assert.equal(statSync(file).mode & 0o777, 0o600);
  const wrongTok = await fetch(`${s.base}/setup`, { method: 'POST', body: new URLSearchParams({ token: 'x'.repeat(22), secret: SECRET }) });
  assert.equal(wrongTok.status, 403);
  s.close();
  const s2 = await up({ SETUP_TOKEN: TOKEN, CLOVA_OCR_SECRET_FILE: file, CLOVA_OCR_INVOKE_URL: 'https://x/general' });
  const st = await (await fetch(`${s2.base}/api/ocr/status`)).json();
  assert.equal(st.clova.configured, true); assert.ok(!JSON.stringify(st).includes(SECRET));
  s2.close();
});
test('SETUP_TOKEN 없으면 /setup 없음', async () => {
  const s = await up({}); assert.equal((await fetch(`${s.base}/setup?token=${TOKEN}`)).status, 404); s.close();
});

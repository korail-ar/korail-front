// server/clova-adapter.mjs(검증·제한·오류 구분 로직)를 그대로 써서
// NCP Cloud Functions(Node.js, CommonJS, main(params))용 단일 파일 index.js를 만든다.
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url);
const adapter = readFileSync(new URL('../server/clova-adapter.mjs', here), 'utf8')
  .replace("import { randomUUID } from 'node:crypto';", "const { randomUUID } = require('node:crypto');")
  .replace(/^export /gm, '');
const wrapper = readFileSync(new URL('./wrapper.js', here), 'utf8');
writeFileSync(new URL('./index.js', here), `/* 자동 생성 파일 — cloud-function/build-function.mjs 로 다시 만드세요 */\n'use strict';\n${adapter}\n${wrapper}`);
console.log('cloud-function/index.js 생성');

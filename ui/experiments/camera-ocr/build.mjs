// 정적 배포용 단일 파일 만들기: src/* → dist/index.html (CLOVA 프록시는 포함되지 않음)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = (p) => readFileSync(new URL('./src/' + p, import.meta.url), 'utf8');
const js = (s) => s.replace(/<\/script/gi, '<\\/script');
let html = r('index.html');
const data = JSON.stringify(JSON.parse(r('facilities.json'))).replace(/</g, '\\u003c');
html = html.replace('<link rel="stylesheet" href="styles.css">', `<style>\n${r('styles.css')}\n</style>`)
  .replace('<script src="matcher.js"></script>', `<script>window.__FACILITIES=${data};${process.env.CLOVA_API ? `window.__CLOVA_API=${JSON.stringify(process.env.CLOVA_API)};` : ''}</script>\n<script>\n${js(r('matcher.js'))}\n</script>`)
  .replace('<script src="ocr-engines.js"></script>', `<script>\n${js(r('ocr-engines.js'))}\n</script>`)
  .replace('<script src="app.js"></script>', `<script>\n${js(r('app.js'))}\n</script>`);
if (/src="(matcher|ocr-engines|app)\.js"|href="styles\.css"/.test(html)) throw new Error('inline failed');
mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/index.html', import.meta.url), html);
console.log('dist/index.html', html.length, 'bytes');

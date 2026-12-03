// 테스트용 가짜 CLOVA General OCR 서버 (실제 CLOVA 아님)
// POST /general  → 현재 mode에 따라 응답 / POST /control {mode,text,delayMs}
import http from 'node:http';
let state = { mode: 'ok', text: '성심당', delayMs: 0 }, calls = 0, lastSecret = null;
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', async () => {
    const send = (s, j) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url === '/control') { state = { ...state, ...JSON.parse(b || '{}') }; calls = 0; return send(200, state); }
    if (req.url === '/stats') return send(200, { calls, lastSecret });
    calls++; lastSecret = req.headers['x-ocr-secret'];
    if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
    if (state.mode === '401') return send(401, { code: '0002', message: 'Secret key validate failed.' });
    if (state.mode === '0023') return send(400, { code: '0023', message: 'API request count reach the upper limit.' });
    if (state.mode === '429') return send(429, { message: 'Too Many Requests' });
    const lines = String(state.text).split('\n');
    send(200, { version: 'V2', images: [{ inferResult: 'SUCCESS', fields: lines.map((t) => ({ inferText: t, inferConfidence: 0.98, lineBreak: true })) }] });
  });
}).listen(Number(process.env.PORT || 9911), '127.0.0.1');

# 원격 함수 모드 확인: 웹페이지(정적, 8801) ↔ 함수 흉내 서버(8802, cloud-function main 그대로 호출) ↔ 가짜 CLOVA(9912)
import asyncio, subprocess, os, json, urllib.request, time, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHIM = r"""
const http=require('http');const fn=require(process.argv[1]);
http.createServer((req,res)=>{let b=[];req.on('data',c=>b.push(c));req.on('end',async()=>{
 const p={CLOVA_OCR_INVOKE_URL:'http://127.0.0.1:9912/general',CLOVA_OCR_SECRET:'S3CRET',ALLOWED_ORIGINS:'http://127.0.0.1:8801',CLOVA_DAILY_LIMIT:30,
  __ow_method:req.method.toLowerCase(),__ow_headers:req.headers,__ow_path:req.url,__ow_body:Buffer.concat(b).toString('base64')};
 global.__methods=(global.__methods||[]);console.log('METHOD',req.method,req.headers['content-type']||'');
 const r=await fn.main(p);res.writeHead(r.statusCode,r.headers||{});res.end(r.body==null?'':typeof r.body==='string'?r.body:JSON.stringify(r.body));});}).listen(8802,'127.0.0.1');
"""
async def main():
    env = {**os.environ}
    subprocess.run(['node', 'build.mjs'], cwd=ROOT, env={**env, 'CLOVA_API': 'http://127.0.0.1:8802/ocr'}, check=True, capture_output=True)
    procs = [subprocess.Popen(['node', 'tests/e2e/fake-clova.mjs'], cwd=ROOT, env={**env, 'PORT': '9912'}),
             subprocess.Popen(['node', '-e', SHIM, os.path.join(ROOT, 'cloud-function/index.js')], cwd=ROOT, stdout=subprocess.PIPE, text=True),
             subprocess.Popen([sys.executable, '-m', 'http.server', '8801', '--bind', '127.0.0.1', '-d', 'dist'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
    time.sleep(1.2)
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:9912/control', data=json.dumps({'mode': 'ok', 'text': '성심당'}).encode(), method='POST'))
    ok = True
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            page = await b.new_page()
            await page.add_init_script("localStorage.setItem('camloc.settings', JSON.stringify({engine:'clova',maxCalls:60,crop:true}))")
            await page.goto('http://127.0.0.1:8801/index.html'); await page.wait_for_function('window.__camlocReady===true')
            await page.click('[data-action=settings]'); await page.wait_for_timeout(800)
            st = await page.inner_text('#st-clova'); print('설정 상태:', st); ok &= '분당' in st
            await page.click('[data-action=intro]')
            import struct, zlib
            def png(w=64, h=48):
                raw = b''.join(b'\x00' + bytes([200, 60, 60]) * w for _ in range(h))
                ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
                return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')
            open('/tmp/r.png', 'wb').write(png())
            await page.set_input_files('#pickInput', '/tmp/r.png'); await page.wait_for_timeout(2500)
            cands = await page.locator('.cand b').all_inner_texts(); print('후보:', cands); ok &= any('성심당' in c for c in cands)
            await b.close()
    finally:
        for pr in procs: pr.terminate()
        out = procs[1].communicate(timeout=3)[0]; print(out.strip())
        ok &= 'OPTIONS' not in out
        subprocess.run(['node', 'build.mjs'], cwd=ROOT, capture_output=True)
    print('REMOTE OK' if ok else 'REMOTE FAIL')
asyncio.run(main())

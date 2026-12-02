"""브라우저 화면 검증 (헤드리스 Chrome + Playwright)
- 카메라: 캔버스에 글자를 그린 가짜 영상 (getUserMedia 대체)
- Google Vision: 네트워크 가로채기로 모의 응답 (실제 Google 호출 아님)
- CLOVA: 실제 server.mjs 프록시 → 가짜 CLOVA 서버(fake-clova.mjs) 왕복 (실제 NAVER 호출 아님)
"""
import asyncio, json, os, struct, subprocess, sys, time, zlib, pathlib
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = ROOT / 'tests' / 'e2e' / 'shots'; SHOTS.mkdir(parents=True, exist_ok=True)
SECRET = 'TEST-ONLY-SECRET-1234'
results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail)); print(('PASS ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail else ''), flush=True)

def png(path, w=64, h=48):
    raw = b''.join(b'\x00' + bytes([200, 220, 255]) * w for _ in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))

FAKE_CAM = r"""
window.__fakeText=['',''];
(()=>{const cv=document.createElement('canvas');cv.width=1280;cv.height=720;const g=cv.getContext('2d');
setInterval(()=>{g.fillStyle='#2a6fdb';g.fillRect(0,0,1280,720);g.fillStyle='#fff';g.fillRect(160,180,960,360);g.fillStyle='#0b2a66';g.font='bold 110px sans-serif';g.textAlign='center';g.fillText(window.__fakeText[0]||'',640,340);g.font='bold 80px sans-serif';g.fillText(window.__fakeText[1]||'',640,470)},100);
window.__tracks=[];
if(navigator.mediaDevices){navigator.mediaDevices.getUserMedia=async()=>{const s=cv.captureStream(15);window.__tracks.push(...s.getTracks());return s};}})();
"""

class Vision:
    def __init__(self): self.mode = 'ok'; self.text = ''; self.delay = 0; self.count = 0; self.queue = []
    async def handle(self, route):
        req = route.request
        cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST'}
        if req.method == 'OPTIONS': return await route.fulfill(status=204, headers=cors)
        self.count += 1
        mode, text, delay = (self.queue.pop(0) if self.queue else (self.mode, self.text, self.delay))
        if delay: await asyncio.sleep(delay)
        if mode == 'badkey': return await route.fulfill(status=400, headers=cors, content_type='application/json', body=json.dumps({'error': {'code': 400, 'message': 'API key not valid. Please pass a valid API key.', 'status': 'INVALID_ARGUMENT'}}))
        if mode == '429': return await route.fulfill(status=429, headers=cors, content_type='application/json', body=json.dumps({'error': {'code': 429, 'message': 'Quota exceeded for quota metric', 'status': 'RESOURCE_EXHAUSTED'}}))
        body = {'responses': [{'fullTextAnnotation': {'text': text + '\n', 'pages': [{'blocks': [{'confidence': 0.96}]}]}} if text else {}]}
        await route.fulfill(status=200, headers=cors, content_type='application/json', body=json.dumps(body))

async def main():
    procs = []
    env0 = {**os.environ}
    procs.append(subprocess.Popen(['node', 'tests/e2e/fake-clova.mjs'], cwd=ROOT, env={**env0, 'PORT': '9911'}))
    procs.append(subprocess.Popen(['node', 'server/server.mjs'], cwd=ROOT, env={**env0, 'PORT': '8801'}))
    procs.append(subprocess.Popen(['node', 'server/server.mjs'], cwd=ROOT, env={**env0, 'PORT': '8802', 'CLOVA_OCR_INVOKE_URL': 'http://127.0.0.1:9911/general', 'CLOVA_OCR_SECRET': SECRET, 'CLOVA_RATE_PER_MINUTE': '5', 'CLOVA_DAILY_LIMIT': '50', 'CLOVA_TIMEOUT_MS': '1500'}))
    time.sleep(1.2)
    A, B = 'http://127.0.0.1:8801/', 'http://127.0.0.1:8802/'
    img1, img2 = str(ROOT / 'tests/e2e/a.png'), str(ROOT / 'tests/e2e/b.png'); png(img1); png(img2, 80, 60)
    vision = Vision()
    try:
        async with async_playwright() as p:
            br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            await ctx.add_init_script(FAKE_CAM)
            async def router(route):
                u = route.request.url
                if u.startswith('http://127.0.0.1'): return await route.continue_()
                if u.startswith('https://vision.googleapis.com/'): return await vision.handle(route)
                return await route.abort()   # 폰트·Tesseract CDN 등 외부 차단
            await ctx.route('**/*', router)
            page = await ctx.new_page()
            errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
            st = lambda: page.evaluate('window.__camlocDebug.state')
            txt = lambda: page.inner_text('#content')
            async def fresh(base, settings=None):
                await page.goto(base); await page.wait_for_function('window.__camlocReady===true')
                await page.evaluate("s=>{localStorage.clear(); if(s) localStorage.setItem('camloc.settings', JSON.stringify(s));}", settings)
                await page.reload(); await page.wait_for_function('window.__camlocReady===true')
            async def mock(text):
                await page.click('[data-action=mock]'); await page.fill('#mockText', text); await page.click('[data-action=runmock]'); await page.wait_for_selector('.readbox')

            # ---------- 모의 OCR + 매칭 + 확인 흐름 ----------
            await fresh(A)
            await page.screenshot(path=str(SHOTS / '01-intro.png'), full_page=False)
            await mock('스토리웨이')
            cands = await page.locator('.cand b').all_inner_texts()
            check('스토리웨이 → 후보 2곳(ID 합치지 않음)', cands == ['스토리웨이 카페', '스토리웨이 편의점'], str(cands))
            check('중복 시설 안내 문구', '같은 이름의 시설이 여러 곳' in await txt())
            check('모의 OCR 표시', '모의 OCR' in await txt())
            await page.screenshot(path=str(SHOTS / '02-result-storyway.png'))
            await page.click('[data-floor="4F"]')
            check('층 조건 4층 → 해당 층 결과 없음 + 숨긴 후보 안내', '고른 층에서는 일치하는 시설이 없어요' in await txt() and '후보 2곳' in await txt())
            await page.click('[data-action=clearfloors]'); await page.click('.cand >> nth=0')
            check('확인 화면(사용자 확인 유지)', await st() == 'confirm' and '바로 앞에 계신가요' in await txt())
            await page.screenshot(path=str(SHOTS / '03-confirm.png'))
            await page.click('[data-action=confirmyes]')
            j = json.loads(await page.text_content('#resultJson'))
            check('결과 NEAR_FACILITY · routeNodeId null · 길안내 불가 · 좌표 없음', j['kind'] == 'NEAR_FACILITY' and j['routeNodeId'] is None and j['routeReady'] is False and not any(k in j for k in ('x', 'y', 'lat', 'lng')), j['facilityId'])
            check('확인 화면에 보행 노드 미연결 표시', '미연결' in await txt() and '시작할 수 없어요' in await txt())
            await page.screenshot(path=str(SHOTS / '04-confirmed.png'), full_page=True)

            await fresh(A); await mock('화장실')
            n_all = await page.locator('.cand').count(); await page.click('[data-floor="3F"]'); n3 = await page.locator('.cand').count()
            check('화장실 → 7곳, 3층 선택 → 4곳', (n_all, n3) == (7, 4), f'{n_all}->{n3}')
            check('일반 시설명 경고', '여러 곳에 있는 시설' in await txt())

            await fresh(A); await mock('39')
            check('"39"만 → 결과 없음(숫자만으로 확정 안 함)', '숫자나 너무 짧은 글자' in await txt())
            await page.click('[data-action=edit]'); await page.fill('#editText', '디저트 39'); await page.click('[data-action=applyedit]')
            check('글자 수정 후 다시 매칭 → 디저트39', await page.locator('.cand b').all_inner_texts() == ['디저트39'] and '글자 직접 수정함' in await txt())
            await fresh(A); await mock('플라잉스큰')
            check('플라잉스큰 → 플라잉스콘(비슷한 글자 표시)', (await page.locator('.cand b').all_inner_texts()) == ['플라잉스콘'] and '비슷한 글자' in await txt())
            await fresh(A); await mock('포카리스웨트\nPOCARI SWEAT')
            check('무관한 글자 → 결과 없음', '일치하는 시설이 없어요' in await txt())

            # ---------- Google Vision (모의 응답) ----------
            await fresh(A, {'engine': 'vision', 'apiKey': ''})
            await page.click('[data-action=camera]'); await page.wait_for_timeout(500)
            check('Vision 키 없음 → 설정 화면 + 안내', await st() == 'settings' and '키가 없어요' in (await page.inner_text('.toast')))

            await fresh(A, {'engine': 'vision', 'apiKey': 'AIzaTEST'})
            vision.mode, vision.text, vision.delay, vision.count = 'badkey', '', 0, 0
            await page.evaluate("window.__fakeText=['성심당','']"); await page.click('[data-action=camera]')
            await page.wait_for_function("document.querySelector('#liveStatus') && document.querySelector('#liveStatus').innerText.includes('실패')", timeout=8000)
            check('잘못된 Vision 키 → 인증 실패 표시, 자동 인식 멈춤', '인증 실패' in await page.inner_text('#liveText') and vision.count == 1, await page.inner_text('#liveText'))

            await fresh(A, {'engine': 'vision', 'apiKey': 'AIzaTEST'})
            vision.mode, vision.text, vision.count = '429', '', 0
            await page.evaluate("window.__fakeText=['성심당','']"); await page.click('[data-action=camera]')
            await page.wait_for_function("document.querySelector('#liveText') && document.querySelector('#liveText').innerText.includes('한도')", timeout=8000)
            check('Vision 429 → 호출 한도 초과 표시', '호출 한도 초과' in await page.inner_text('#liveText'))

            await fresh(A, {'engine': 'vision', 'apiKey': 'AIzaTEST'})
            vision.mode, vision.text, vision.count = 'ok', 'POCARI SWEAT', 0
            await page.evaluate("window.__fakeText=['POCARI','SWEAT']"); await page.click('[data-action=camera]')
            await page.wait_for_function("document.querySelector('#liveStatus') && document.querySelector('#liveStatus').innerText.includes('일치하는')", timeout=8000)
            await page.screenshot(path=str(SHOTS / '05-live-nomatch.png'))
            c1 = vision.count; await page.wait_for_timeout(4000); c2 = vision.count
            check('같은 화면 4초 유지 → 추가 호출 없음', c1 == 1 and c2 == 1, f'{c1}->{c2}')
            vision.text = '플라잉스콘\nFLYING SCONE'; await page.evaluate("window.__fakeText=['플라잉스콘','FLYING SCONE']")
            await page.wait_for_function("window.__camlocDebug.state==='result'", timeout=8000)
            ended = await page.evaluate("window.__tracks.every(t=>t.readyState==='ended')")
            check('글자 바뀜 → 1회 추가 호출 → 후보 화면, 카메라 트랙 정지', vision.count == 2 and (await page.locator('.cand b').all_inner_texts()) == ['플라잉스콘'] and ended, f'calls={vision.count} ended={ended}')
            check('클라우드 전송 안내 표시(기기 내 처리 문구 없음)', 'Google Cloud로 전송' in await txt() and '기기 안에서' not in await txt())
            await page.screenshot(path=str(SHOTS / '06-result-live-vision.png'), full_page=True)

            await fresh(A, {'engine': 'vision', 'apiKey': 'AIzaTEST'})
            vision.mode, vision.text, vision.delay, vision.count = 'ok', '성심당', 3, 0
            await page.evaluate("window.__fakeText=['성심당','']"); await page.click('[data-action=camera]')
            for _ in range(40):
                if vision.count >= 1: break
                await page.wait_for_timeout(100)
            await page.click('[data-action=cancel]'); await page.wait_for_timeout(4000)
            ended = await page.evaluate("window.__tracks.every(t=>t.readyState==='ended')")
            check('인식 중 취소 → 늦게 온 결과가 화면을 덮지 않음, 트랙 정지', await st() == 'intro' and ended and await page.locator('.cand').count() == 0, f'state={await st()} calls={vision.count}')
            vision.delay = 0

            await fresh(A, {'engine': 'vision', 'apiKey': 'AIzaTEST'})
            vision.count = 0; vision.queue = [('ok', '성심당', 2.5), ('ok', '플라잉스콘', 0.1)]
            await page.set_input_files('#pickInput', img1); await page.wait_for_timeout(200); await page.set_input_files('#pickInput', img2)
            await page.wait_for_timeout(3500)
            names = await page.locator('.cand b').all_inner_texts()
            check('사진 연속 선택 → 마지막 사진 결과만 반영', await st() == 'result' and names == ['플라잉스콘'], f'{names} calls={vision.count}')

            # ---------- CLOVA: 미설정 서버 ----------
            await fresh(A, {'engine': 'clova'})
            await page.click('[data-action=settings]'); await page.wait_for_timeout(600)
            check('CLOVA 미설정 상태 표시', '설정되지 않았어요' in await page.inner_text('#st-clova'), await page.inner_text('#st-clova'))
            await page.click('[data-action=intro]'); await page.click('[data-action=camera]'); await page.wait_for_timeout(600)
            check('CLOVA 미설정 → 카메라 대신 설정 안내', await st() == 'settings')

            # ---------- CLOVA: 프록시 → 가짜 CLOVA ----------
            import urllib.request
            def ctl(**k):
                urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:9911/control', data=json.dumps(k).encode(), method='POST')).read()
            def stats(): return json.loads(urllib.request.urlopen('http://127.0.0.1:9911/stats').read())
            await fresh(B, {'engine': 'clova'})
            await page.click('[data-action=settings]'); await page.wait_for_timeout(600)
            check('CLOVA 설정됨 상태(한도 표시)', '분당 5회' in await page.inner_text('#st-clova'), await page.inner_text('#st-clova'))
            await page.click('[data-action=intro]')
            async def clova_photo(mode, text='', delay=0, wait=2500):
                ctl(mode=mode, text=text, delayMs=delay)
                await page.set_input_files('#pickInput', img1); await page.wait_for_timeout(wait)
            await clova_photo('ok', '디저트 39')
            check('CLOVA 정상 → 프록시 경유 결과·후보', (await page.locator('.cand b').all_inner_texts()) == ['디저트39'] and 'NAVER CLOVA' in await txt(), await st())
            check('가짜 CLOVA가 받은 X-OCR-SECRET = 서버 환경변수 값', stats()['lastSecret'] == SECRET)
            leaks = []
            for path in ['', 'app.js', 'ocr-engines.js', 'api/ocr/status']:
                body = urllib.request.urlopen(B + path).read().decode()
                if SECRET in body: leaks.append(path)
            ls = await page.evaluate('JSON.stringify(localStorage)')
            check('Secret이 화면·JS·상태 응답·브라우저 저장소에 없음', not leaks and SECRET not in ls, str(leaks))
            await clova_photo('401'); check('CLOVA 401 → 인증 실패', '인증 실패' in await txt())
            await clova_photo('0023'); check('CLOVA 0023 → 호출 한도 초과', '호출 한도 초과' in await txt())
            await clova_photo('ok', '성심당', 3000, 2500); check('CLOVA 응답 지연 → 시간 초과', '시간 초과' in await txt())
            await clova_photo('429'); check('CLOVA HTTP 429 → 호출 속도 제한', '호출 속도 제한' in await txt())
            await clova_photo('ok', '성심당'); check('프록시 분당 제한 초과 → 속도 제한 + 재시도 시간', '호출 속도 제한' in await txt() and '초 뒤' in await txt(), (await txt())[:120])

            await fresh(B, {'engine': 'clova'})
            ctl(mode='ok', text='성심당', delayMs=0)
            r = await page.evaluate("fetch('api/ocr/clova',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:'R0lGODlh',format:'gif'})}).then(r=>r.status)")
            check('프록시: 지원하지 않는 형식 거부(415)', r == 415)

            check('페이지 스크립트 오류 없음', not errors, '; '.join(errors[:3]))
            await br.close()
    finally:
        for pr in procs: pr.terminate()
    fails = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(fails)}/{len(results)} passed')
    sys.exit(1 if fails else 0)

asyncio.run(main())

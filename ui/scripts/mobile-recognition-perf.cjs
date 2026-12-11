/* Capture ORB worker timing in Android Chrome through an ADB forwarded DevTools port. */
/* eslint-disable no-await-in-loop -- camera readiness requires sequential polling */
const { WebSocket } = globalThis;

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function main() {
  const pages = await fetch('http://127.0.0.1:9222/json').then((response) => response.json());
  const page = pages.find((item) => item.type === 'page' && item.url.includes('127.0.0.1:3005/start?run=4'));
  if (!page) throw new Error('Android Chrome test page not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    if (!message.id || !pending.has(message.id)) return;
    pending.get(message.id)(message);
    pending.delete(message.id);
  });
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const send = (method, params = {}) => new Promise((resolve) => {
    nextId += 1;
    const id = nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.error || result.result?.exceptionDetails) throw new Error(JSON.stringify(result));
    return result.result?.result?.value;
  };
  const hook = `(() => {
    const NativeWorker = window.Worker;
    window.__orbTimings = [];
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', (event) => {
          if (event.data?.type === 'result' && typeof event.data.elapsedMs === 'number') {
            window.__orbTimings.push({ elapsedMs: event.data.elapsedMs,
              at: performance.now(), status: event.data.status });
          }
        });
      }
    };
  })();`;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: hook });
  await send('Page.reload', { ignoreCache: true });
  let buttonFound = false;
  for (let attempt = 0; attempt < 10 && !buttonFound; attempt += 1) {
    await delay(1000);
    buttonFound = await evaluate(`Boolean([...document.querySelectorAll('button')]
      .find((button) => button.textContent.includes('카메라 켜기')))`);
  }
  if (!buttonFound) throw new Error(`Camera button missing: ${await evaluate('location.href')}`);
  await evaluate(`[...document.querySelectorAll('button')]
    .find((button) => button.textContent.includes('카메라 켜기')).click()`);
  let cameraReady = false;
  for (let attempt = 0; attempt < 20 && !cameraReady; attempt += 1) {
    await delay(1000);
    cameraReady = await evaluate("Boolean(document.querySelector('video')?.videoWidth)");
  }
  if (!cameraReady) throw new Error(`Camera did not start: ${await evaluate('document.body.innerText.slice(0, 1000)')}`);
  await delay(20000);
  const baseline = await evaluate('window.__orbTimings ?? []');
  await evaluate("document.querySelector('#recognition-consent-inline')?.click()");
  await delay(35000);
  const after = await evaluate('window.__orbTimings ?? []');
  const consented = after.filter((item) => item.at > (baseline.at(-1)?.at ?? 0));
  const median = (items) => {
    const values = items.map((item) => item.elapsedMs).sort((a, b) => a - b);
    return values.length ? Math.round(values[Math.floor(values.length / 2)]) : null;
  };
  const result = { baselineFrames: baseline.length, consentedFrames: consented.length,
    baselineMedianMs: median(baseline), consentedMedianMs: median(consented),
    collectionRequests: await evaluate("performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/api/recognition-collection')).length"),
    cameraReady };
  globalThis.process.stdout.write(`${JSON.stringify(result)}\n`);
  ws.close();
}

main().catch((error) => { globalThis.process.stderr.write(`${error.stack}\n`); globalThis.process.exitCode = 1; });


// Take the entry's screenshots with the game's own code in a real browser: serve game/, open each
// ?shot= scene from shots.json in headless Chrome at 1280x720, wait for window.__shotReady, and
// save a JPEG under screenshots/ (quality stepped down until it is within 256 KiB). Prints any
// console error the page raised. Node 22+, standard library only (the built-in WebSocket).
//
//   node tools/take-shots.mjs [--chrome PATH] [--only NAME] [--out DIR] [--list shots.json]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const chromePath = opt('--chrome', process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const only = opt('--only', null);
const outDir = opt('--out', join(root, 'screenshots'));
const SERVE_PORT = 8040;
const DEBUG_PORT = 9440;
const MAX_BYTES = 262144;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, what) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) for (const l of listeners) l(msg);
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  return {
    opened,
    send(method, params = {}) {
      id += 1;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(fn) {
      listeners.push(fn);
    },
    close() {
      ws.close();
    },
  };
}

const shots = JSON.parse(readFileSync(opt('--list', join(root, 'shots.json')), 'utf8')).filter((s) => !only || s.name.includes(only));
mkdirSync(outDir, { recursive: true });

const server = spawn(process.execPath, [join(root, 'serve.ts'), '--port', String(SERVE_PORT)], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'farwake-shots-'));
const chrome = spawn(chromePath, [
  '--headless=new',
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`,
  '--window-size=1280,720',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
], { stdio: 'ignore' });

try {
  await waitFor(() => fetch(`http://127.0.0.1:${SERVE_PORT}/index.html`).then((r) => r.ok), 10000, 'the game server');
  const targets = await waitFor(() => fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((r) => r.json()).then((list) => list.filter((t) => t.type === 'page')).then((p) => (p.length ? p : null)), 15000, 'Chrome');
  const page = connect(targets[0].webSocketDebuggerUrl);
  await page.opened;
  const errors = [];
  page.on((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  for (const shot of shots) {
    errors.length = 0;
    const started = Date.now();
    await page.send('Page.navigate', { url: `http://127.0.0.1:${SERVE_PORT}/index.html${shot.query}` });
    await waitFor(async () => (await page.send('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true })).result.value, 30000, `${shot.name} to be staged`);
    let quality = 90;
    let bytes;
    for (;;) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality, captureBeyondViewport: false });
      bytes = Buffer.from(data, 'base64');
      if (bytes.length <= MAX_BYTES || quality <= 50) break;
      quality -= 4;
    }
    writeFileSync(join(outDir, shot.name), bytes);
    console.log(`${shot.name}: ${bytes.length} bytes, quality ${quality}, ${Date.now() - started} ms${errors.length ? `\n  page errors: ${errors.join('\n  ')}` : ''}`);
  }
  page.close();
} finally {
  chrome.kill();
  server.kill();
}

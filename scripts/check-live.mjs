#!/usr/bin/env node
// Opens a deployed editor in Chrome several times, each with a new profile and
// so an empty cache, and reports whether it started. verify-release.mjs asks
// whether the right files are served; this asks whether a browser gets them all.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `Usage: node scripts/check-live.mjs EDITOR_URL [--loads N]

Open EDITOR_URL (such as https://example.com/index.html) in headless Chrome,
one load after another, and exit 1 if the editor fails to start in any of them.
  --loads N   how many times to load it, 1 to 20 (default 8)
  -h, --help  show this message
Set CHROME_PATH if Chrome is not found.`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium']) {
    const r = spawnSync('which', [name], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  throw new Error('No Chrome found; set CHROME_PATH');
}

// One load: { started, ms, files, failed: { reason: count } }. The editor counts
// as started once its last panel is built, which needs every module.
export async function loadOnce(url, { timeout = 30000 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'schematica-live-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const gone = new Promise((r) => { chrome.once('exit', r); chrome.once('error', r); });
  let ws;
  try {
    let target;
    for (let i = 0; i < 120 && !target; i++) {
      await sleep(250);
      try {
        const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
      } catch { /* not up yet */ }
    }
    if (!target) throw new Error('Chrome did not start');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, reject) => { ws.onopen = r; ws.onerror = () => reject(new Error('Chrome closed the connection')); });
    let seq = 0, files = 0;
    const pending = new Map(), failed = {};
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { pending.get(m.id)?.(m.result); pending.delete(m.id); }
      const miss = m.method === 'Network.loadingFailed' && !m.params.canceled ? m.params.errorText
        : m.method === 'Network.responseReceived' && m.params.response.status >= 400 ? `HTTP ${m.params.response.status}` : '';
      if (miss) failed[miss] = (failed[miss] || 0) + 1;
      if (m.method === 'Network.loadingFinished') files++;
    };
    const send = (method, params = {}) => new Promise((r) => { pending.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
    await send('Network.enable');
    await send('Page.enable');
    // A new Chrome drops connections while it is still reading its certificates.
    await sleep(1500);
    const from = Date.now();
    const navigation = await send('Page.navigate', { url });
    let started = false;
    while (!started && !navigation?.errorText && Date.now() - from < timeout) {
      await sleep(200);
      const state = (await send('Runtime.evaluate', { returnByValue: true, expression: `({ done: document.readyState === 'complete', started: !!document.getElementById('ai-preview-enabled') })` }))?.result?.value;
      started = !!(state?.done && state.started);
      // A module that did not arrive is not asked for again.
      if (state?.done && !started && Object.keys(failed).length) break;
    }
    return { started, ms: Date.now() - from, files, failed };
  } finally {
    ws?.close();
    chrome.kill();
    await Promise.race([gone, sleep(5000)]);
    // Chrome's helpers can still be writing here; a leftover temporary folder
    // says nothing about the site.
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the system to clear */ }
  }
}

async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); return 0; }
  let url = '', loads = 8;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--loads') loads = Number(argv[++i]);
    else if (argv[i].startsWith('-') || url) { console.error(`Unknown argument: ${argv[i]}\n${USAGE}`); return 1; }
    else url = argv[i];
  }
  if (!/^https?:\/\/[^/]/.test(url) || !Number.isInteger(loads) || loads < 1 || loads > 20) { console.error(USAGE); return 1; }
  let good = 0;
  for (let i = 1; i <= loads; i++) {
    if (i > 1) await sleep(1000);
    const { started, ms, files, failed } = await loadOnce(url);
    if (started) good++;
    const why = Object.entries(failed).map(([reason, n]) => `${n} x ${reason}`).join(', ');
    console.log(`${started ? 'PASS' : 'FAIL'} load ${i}: ${started ? 'started' : 'did not start'} after ${(ms / 1000).toFixed(1)}s, ${files} files${why ? `, failed: ${why}` : ''}`);
  }
  console.log(`${good}/${loads} loads started the editor`);
  return good === loads ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; }
}

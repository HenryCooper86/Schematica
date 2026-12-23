// A picture of the board for an agent to look at. A browser already on this
// machine draws it, because the board is SVG and an agent's model reads PNG;
// nothing is installed, and without a browser only this one tool is missing.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Models scale larger pictures down to about this, so more is only weight.
const MAX_SIDE = 1568, MIN_SIDE = 200, TIMEOUT_MS = 30000;
const PLACES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((base) => [join(base, 'Google/Chrome/Application/chrome.exe'), join(base, 'Microsoft/Edge/Application/msedge.exe')])];

export function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const placed = PLACES.find((path) => existsSync(path));
  if (placed || process.platform === 'win32') return placed || null;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

export function pictureSize({ w, h }) {
  const scale = Math.min(2, MAX_SIDE / Math.max(w, h));
  return { width: Math.max(MIN_SIDE, Math.round(w * scale)), height: Math.max(MIN_SIDE, Math.round(h * scale)) };
}

// `svg` as PNG bytes. It is shown through an <img>, where an SVG runs no
// script and loads nothing.
export async function pictureOf(svg, bounds, { browser = findBrowser(), signal } = {}) {
  if (!browser) throw new Error('No Chrome, Chromium or Edge was found to draw the picture. Set CHROME_PATH, or use export_svg and open the file.');
  const { width, height } = pictureSize(bounds), dir = await mkdtemp(join(tmpdir(), 'schematica-picture-'));
  try {
    const page = join(dir, 'board.html'), out = join(dir, 'board.png');
    await writeFile(join(dir, 'board.svg'), svg);
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#fff}img{display:block;width:${width}px;height:${height}px;object-fit:contain}</style><img src="board.svg" alt="">`);
    // Containers often run as root, where Chrome's own sandbox cannot start.
    const root = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
    const child = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', ...root,
      `--user-data-dir=${join(dir, 'profile')}`, `--window-size=${width},${height}`, `--screenshot=${out}`, pathToFileURL(page).href], { stdio: 'ignore' });
    const stop = () => child.kill('SIGKILL');
    const timer = setTimeout(stop, TIMEOUT_MS);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      await new Promise((done, failed) => { child.once('error', failed); child.once('exit', done); });
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
    signal?.throwIfAborted();
    const png = await readFile(out).catch(() => null);
    if (!png?.length) throw new Error('The browser did not draw the picture. Use export_svg and open the file instead.');
    return png;
  } finally {
    // The browser may still be writing its profile as it exits.
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
  }
}

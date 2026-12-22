import { runTeamReviewChecks } from './team-review.mjs';
import { runKiCadUpdateChecks } from './kicad-update.mjs';
import { runGuidedReviewChecks } from './guided-review.mjs';
// Native Safari/Firefox regression checks using W3C WebDriver, with no npm dependencies.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEngineeringChecks } from './engineering.mjs';
import { runTechnicalReportChecks } from './technical-report.mjs';
import { runPresentationChecks } from './presentation.mjs';
import { runExploreChecks } from './explore.mjs';
import { runPerformance } from './performance.mjs';
import { runEnhancementChecks } from './enhancements.mjs';
import { createWaitFor } from './wait.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const browser = process.argv[2] || 'firefox';
if (!['firefox', 'safari'].includes(browser)) throw new Error('Usage: node tests/e2e/cross-browser.mjs firefox|safari');
const output = resolve(process.env.VALIDATION_OUTPUT || join(ROOT, '.acceptance', browser));
await mkdir(output, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
const capture = `<script>window.__validationErrors=[];addEventListener('error',e=>window.__validationErrors.push(e.message||'Resource: '+e.target?.src),true);addEventListener('unhandledrejection',e=>window.__validationErrors.push(String(e.reason)));</script>`;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    const file = resolve(ROOT, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    let body = await readFile(file);
    if (file === join(ROOT, 'index.html')) body = body.toString().replace('<head>', '<head>' + capture);
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const probe = createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r));
const port = probe.address().port; await new Promise(r => probe.close(r));
const driver = spawn(browser === 'safari' ? '/usr/bin/safaridriver' : (process.env.GECKODRIVER_PATH || 'geckodriver'), ['--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
// The driver leads a process group of its own, so that the browser it started
// goes with it. One left behind would keep this process from ending.
const stopDriver = () => { try { process.kill(-driver.pid, 'SIGKILL'); } catch { driver.kill('SIGKILL'); } };
let driverLog = '', session;
driver.on('error', e => { driverLog += e.message; });
for (const stream of [driver.stdout, driver.stderr]) stream.on('data', d => { driverLog = (driverLog + d).slice(-12000); });
let lastCommand = 'none';
const request = async (method, path, body) => {
  lastCommand = `${method} ${path.replace(/^\/session\/[^/]+/, '')} ${body?.args ? body.args[0] : JSON.stringify(body ?? '')}`.replace(/\s+/g, ' ').slice(0, 300);
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(60000) });
  const data = await r.json();
  if (!r.ok || data.value?.error) throw new Error(data.value?.message || JSON.stringify(data));
  return data.value;
};
const command = (path, body = {}, method = 'POST') => request(method, `/session/${session}${path}`, body);
const report = { browser, created: new Date().toISOString(), checks: [] };
function check(name, passed, detail) {
  report.checks.push({ name, passed: !!passed, ...(detail ? { detail } : {}) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + JSON.stringify(detail) : ''}`);
  if (!passed) throw new Error(name);
}
const js = async expression => {
  const result = await command('/execute/async', { script: `const done=arguments[arguments.length-1];try{Promise.resolve((0,eval)(arguments[0])).then(value=>done({ok:true,value:value??null}),error=>done({ok:false,error:String(error.stack||error)}))}catch(error){done({ok:false,error:String(error.stack||error)})}`, args: [expression] });
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const waitFor = createWaitFor(js, sleep);
const key = async (value, code, keyCode, modifiers = 0) => {
  const keys = { Enter: '\uE007', Escape: '\uE00C', ArrowRight: '\uE014', ArrowLeft: '\uE012', Tab: '\uE004', Backspace: '\uE003', Delete: '\uE017' };
  const valueKey = keys[value] || value;
  const mods = [[1,'\uE00A'],[2,'\uE009'],[4,'\uE03D'],[8,'\uE008']].filter(([mask]) => modifiers & mask).map(([,v]) => v);
  await command('/actions', { actions: [{ type: 'key', id: 'keyboard', actions: [...mods.map(value => ({ type:'keyDown', value })), {type:'keyDown',value:valueKey}, {type:'keyUp',value:valueKey}, ...mods.reverse().map(value => ({type:'keyUp',value}))] }] });
};
const center = sel => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const click = (x, y) => command('/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
  { type: 'pointerMove', x: Math.round(x), y: Math.round(y), origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
const screenshot = async name => writeFile(join(output, name + '.png'), Buffer.from(await request('GET', `/session/${session}/screenshot`), 'base64'));
const load = async () => {
  if (session) {
    const previous = await js('window.__validationErrors || []').catch(() => []); errors.push(...previous);
  }
  await command('/url', { url: origin + '/' });
  await js(`(async()=>{localStorage.clear();const {EXAMPLES}=await import('/src/examples.js');localStorage.setItem('schematica.autosave',JSON.stringify(EXAMPLES.find(e=>e.id==='weather-station').doc));return true})()`);
  await command('/refresh');
  for (let i = 0; i < 100; i++) {
    if (await js(`!!document.getElementById('btn-engineering') && document.querySelectorAll('#canvas .node').length>0`).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error('Editor did not initialize');
};
// A run takes one to two minutes. When the browser stops answering, every poll
// waits a minute for it, so the whole run has a limit, below that of the CI job,
// and says where it stopped.
const WATCHDOG_S = Number(process.env.E2E_WATCHDOG_S) || 360;
const finish = async () => {
  report.errors = errors;
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(join(output, 'driver.log'), driverLog);
};
const exit = async (code) => {
  stopDriver();
  await new Promise((done) => process.stdout.write('', done));
  process.exit(code);
};
setTimeout(async () => {
  report.passed = false;
  report.error = `The run did not finish within ${WATCHDOG_S}s. Last check: ${report.checks.at(-1)?.name ?? 'none'}. Last command: ${lastCommand}`;
  console.log(`FAIL watchdog — ${report.error}`);
  await finish().catch((error) => console.log(String(error)));
  await exit(1);
}, WATCHDOG_S * 1000);
try {
  let ready = false;
  for (let i=0;i<100;i++) { try { await request('GET','/status'); ready=true; break; } catch { if (driver.exitCode !== null) break; await sleep(100); } }
  if (!ready) throw new Error('Driver did not start: ' + driverLog);
  const capabilities = { browserName: browser, ...(browser === 'firefox' ? { 'moz:firefoxOptions': { args: ['-headless'], ...(process.env.FIREFOX_PATH ? {binary:process.env.FIREFOX_PATH} : {}) } } : {}) };
  const started = await request('POST','/session',{capabilities:{alwaysMatch:capabilities}});
  session = started.sessionId; report.capabilities = started.capabilities;
  await command('/timeouts', { script: 60000, pageLoad: 60000 });
  await command('/window/rect', { width: 1500, height: 950 });
  if (browser === 'safari') {
    // safaridriver accepts native actions while Safari is hidden, but dispatches
    // no DOM input. Activate its automation window before loading native checks.
    await new Promise((resolve, reject) => {
      const activation = spawn('/usr/bin/open', ['-a', 'Safari']);
      activation.once('error', reject);
      activation.once('exit', code => code === 0 ? resolve() : reject(new Error(`Safari activation exited ${code}`)));
    });
  }
  await load();
  if (browser === 'safari') {
    for (let i = 0; i < 100; i++) {
      report.nativeInput = await js(`({visibility:document.visibilityState,focused:document.hasFocus()})`);
      if (report.nativeInput.visibility === 'visible' && report.nativeInput.focused) break;
      await sleep(100);
    }
    check('native Safari window is visible and focused', report.nativeInput.visibility === 'visible' && report.nativeInput.focused, report.nativeInput);
  }
  check('editor initializes', await js(`!!document.querySelector('#canvas .node')`));
  report.viewport = await js(`({width:innerWidth,height:innerHeight})`);
  check('toolbar stays within the viewport', await js(`document.getElementById('toolbar').scrollWidth<=innerWidth`));
  await screenshot('editor');
  const dragTarget = await js(`(()=>{const node=document.querySelector('#canvas .node');const r=node.querySelector('.card').getBoundingClientRect();return {id:node.dataset.id,transform:node.getAttribute('transform'),x:Math.round(r.x+r.width/2),y:Math.round(r.y+18)}})()`);
  await command('/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', duration: 0, origin: 'viewport', x: dragTarget.x, y: dragTarget.y },
    { type: 'pointerDown', button: 0 },
    { type: 'pointerMove', duration: 250, origin: 'viewport', x: dragTarget.x+60, y: dragTarget.y+30 },
    { type: 'pointerUp', button: 0 }
  ] }] });
  check('native pointer drag moves a part', await js(`document.querySelector('[data-id="${dragTarget.id}"].node').getAttribute('transform')!==${JSON.stringify(dragTarget.transform)}`));
  await js(`document.getElementById('undo').click();true`);
  check('undo restores native pointer movement', await js(`document.querySelector('[data-id="${dragTarget.id}"].node').getAttribute('transform')===${JSON.stringify(dragTarget.transform)}`));
  // Settle the preceding drag/undo autosave before measuring read-only exploration.
  await js(`window.dispatchEvent(new Event('pagehide'));true`);
  await runExploreChecks({ js, key, check, sleep, waitFor });
  await load();
  await runEngineeringChecks({ js, key, check, sleep });
  await runEnhancementChecks({ js, check });
  await screenshot('engineering-board');
  await js(`window.dispatchEvent(new Event('pagehide'));true`);
  const saved = await js(`localStorage.getItem('schematica.autosave')`);
  await command('/refresh'); await sleep(250);
  check('reload recovers the saved architecture', await js(`localStorage.getItem('schematica.autosave')===${JSON.stringify(saved)}&&document.querySelectorAll('#canvas .node').length===1`));
  if (process.env.KICAD_MANIFEST) {
    const { runKiCadChecks } = await import('./kicad.mjs');
    report.kicad = await runKiCadChecks({ js, check, manifest: JSON.parse(await readFile(process.env.KICAD_MANIFEST, 'utf8')) });
  }
  await load();
  await runGuidedReviewChecks({js,key,check,sleep,click,center});
  await runKiCadUpdateChecks({js,check,sleep});
  await load();
  report.performance = await runPerformance({ js });
  await runPresentationChecks({ js, key, check, sleep });
  await screenshot('presentation');
  await runTeamReviewChecks({js,check,sleep,capture:screenshot,navigate:async url=>{errors.push(...await js('window.__validationErrors || []').catch(()=>[]));await command('/url',{url});if(url!=='about:blank')await js(`(()=>{window.__validationErrors=[];addEventListener('error',e=>window.__validationErrors.push(e.message||'Resource error'));addEventListener('unhandledrejection',e=>window.__validationErrors.push(String(e.reason)));return true})()`);}});
  await load();
  await runTechnicalReportChecks({ js, check, sleep, waitFor, capture: screenshot,
    resize: (width, height) => command('/window/rect', { width, height }),
    restoreViewport: () => command('/window/rect', { width: 1500, height: 950 }) });
  errors.push(...await js('window.__validationErrors || []'));
  check('no captured browser errors or unhandled rejections', errors.length === 0, errors);
  report.passed = true;
} catch (error) {
  report.passed = false; report.error = String(error.stack || error);
  if (session) await screenshot('failure').catch(() => {});
  console.error(report.error); process.exitCode = 1;
} finally {
  await finish();
  if (session) await request('DELETE', `/session/${session}`).catch(() => {});
  console.log(`${report.checks.filter(c=>c.passed).length}/${report.checks.length} checks passed; ${join(output, 'report.json')}`);
  await exit(process.exitCode ?? 0);
}

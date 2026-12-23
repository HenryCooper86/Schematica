// A board from text, Copy as Mermaid, the embedded viewer inside another
// site's page, and review comments on the canvas.
import { createServer } from 'node:http';
import { Store, newDoc, addNode, addWire, addZone } from '../../src/state.js';
import { encodeShare } from '../../src/share.js';
import { addComment } from '../../src/comments.js';
import { createAppServer } from '../../server/index.js';

export async function runExchangeChecks({ js, key, check, sleep, send, origin, waitFor, center, click, capture, targets }) {
  const load = async (doc, nodes) => {
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `${origin}/index.html#${await encodeShare(doc)}` });
    await waitFor(`document.querySelectorAll('#canvas .node').length === ${nodes} && !!document.getElementById('comment-thread')`, { tries: 200, label: 'the board did not open:' });
    await sleep(300);
  };
  const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const store = new Store(newDoc('Exchange checks')), mcu = addNode(store, 'mcu', 120, 160), air = addNode(store, 'temp', 480, 160);
  addZone(store, { x: 430, y: 110, w: 260, h: 200 }, 'Sensors');
  addWire(store, 'i2c', { node: mcu, port: 'i2c' }, { node: air, port: 'i2c' });
  store.apply((d) => { d.journey = [{ id: 's1', label: 'Start', caption: 'The controller', view: { cx: 200, cy: 220, zoom: 1 }, targets: { nodes: [mcu], wires: [], zones: [] }, stops: [] }]; });
  await load(store.doc, 2);
  await js(`window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; }, readText: async () => window.__copied } }); true`);

  // ---- Out as Mermaid, back in as a board ----
  await js(`document.getElementById('btn-export').click(); document.getElementById('export-mermaid-copy').click(); true`);
  await sleep(150);
  const copied = await js(`window.__copied`);
  check('Copy as Mermaid writes the zones, parts and connection', /^flowchart LR\n/.test(copied) && copied.includes('subgraph z1["Sensors"]') && copied.includes('|"I2C"|') && !await js(`document.getElementById('export-dialog').open`), copied);
  await js(`document.getElementById('canvas').focus(); true`);
  await key('v', 'KeyV', 86, 2);
  await sleep(300);
  const pasted = await js(`(() => { const d = document.getElementById('text-dialog'); return { open: d.open, text: d.querySelector('textarea')?.value === window.__copied, summary: d.querySelector('[data-summary]')?.textContent, preview: d.querySelectorAll('[data-preview] .node').length }; })()`);
  check('pasting a Mermaid diagram on the canvas opens it as a board to look at', pasted.open && pasted.text && pasted.preview === 2 && pasted.summary.startsWith('Parts: 2 · Connections: 1 · Zones: 1'), JSON.stringify(pasted));
  await js(`(() => { const t = document.getElementById('text-source'); t.value = 'graph LR\\nm[MCU] --- i[IMU]\\nm --> x[Frobnicator]\\nsubgraph Rack\\n s[Web server]\\nend'; t.dispatchEvent(new Event('input')); })(); true`);
  check('while the text is being read it cannot be added', await js(`document.querySelector('[data-add-board]').disabled`));
  await sleep(450);
  const guess = await js(`(() => { const d = document.getElementById('text-dialog'); return { summary: d.querySelector('[data-summary]').textContent, first: d.querySelector('[data-part]').dataset.part, wires: [...d.querySelectorAll('[data-wire] option')].map(o => o.value) }; })()`);
  check('what had to be guessed is counted and listed first', guess.summary.includes('To check: parts 1, connections 1') && guess.first === 'x' && guess.wires.includes('spi'), JSON.stringify(guess));
  await capture?.('text-import');
  await js(`(() => { const d = document.getElementById('text-dialog'); let s = d.querySelector('[data-part="x"]'); s.focus(); s.value = 'relay'; s.dispatchEvent(new Event('change', { bubbles: true })); s = d.querySelector('[data-wire]'); s.value = 'spi'; s.dispatchEvent(new Event('change', { bubbles: true })); })(); true`);
  await sleep(100);
  const settled = await js(`(() => { const d = document.getElementById('text-dialog'); return { part: d.querySelector('[data-part="x"]').value, labels: [...d.querySelectorAll('[data-preview] .wire-label')].map(e => e.textContent).join(), summary: d.querySelector('[data-summary]').textContent }; })()`);
  check('a correction redraws the board', settled.part === 'relay' && settled.labels.includes('SPI') && settled.labels.includes('GPIO'), JSON.stringify(settled));
  await js(`document.querySelector('[data-add-board]').click(); true`);
  await sleep(250);
  const added = await js(`({ nodes: document.querySelectorAll('#canvas .node').length, wires: document.querySelectorAll('#canvas .wire').length, bad: document.querySelectorAll('#canvas .wire.invalid').length, open: document.getElementById('text-dialog').open, title: document.getElementById('title').value })`);
  check('adding keeps the board that was there', added.nodes === 6 && added.wires === 3 && !added.bad && !added.open && added.title === 'Exchange checks', JSON.stringify(added));
  await js(`document.getElementById('undo').click(); true`);
  await sleep(100);
  check('it is one undo step', await count('#canvas .node') === 2);
  await js(`document.getElementById('btn-text').click(); (() => { const t = document.getElementById('text-source'); t.value = 'sequenceDiagram\\nA->>B: hi'; t.dispatchEvent(new Event('input')); })(); true`);
  await sleep(400);
  check('another kind of diagram is refused in words', await js(`document.querySelector('#text-dialog [data-summary]').textContent.includes('sequenceDiagram') && document.querySelector('[data-add-board]').disabled`));
  await js(`(() => { const t = document.getElementById('text-source'); t.value = '- Rack\\n  - Web server\\n  - Database'; t.dispatchEvent(new Event('input')); })(); true`);
  await sleep(400);
  await js(`(() => { const r = document.querySelector('[name=text-nesting][value=links]'); r.click(); })(); true`);
  check('a list can be drawn as connections instead of zones', await js(`document.querySelectorAll('#text-dialog [data-preview] .node').length === 3 && document.querySelectorAll('#text-dialog [data-preview] .zone').length === 0`));
  await js(`document.querySelector('#text-dialog [data-close]').click(); true`);

  await js(`(() => { const t = new DataTransfer(), i = document.getElementById('file-input'); t.items.add(new File(['graph LR\\nA[MCU] --> B[Relay]'], 'plan.mmd')); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); })(); true`);
  await sleep(300);
  check('opening a .mmd file shows it as a board to add', await js(`document.getElementById('text-dialog').open && document.querySelectorAll('#text-dialog [data-preview] .node').length === 2`) && await count('#canvas .node') === 2);
  await js(`document.querySelector('#text-dialog [data-close]').click(); true`);

  // ---- The viewer, inside a page of another origin ----
  await js(`document.getElementById('btn-export').click(); document.getElementById('export-embed-go').click(); true`);
  await sleep(200);
  const embed = await js(`({ open: document.getElementById('embed-dialog').open, link: document.getElementById('embed-link').value, code: document.getElementById('embed-code').value })`);
  check('Embed gives an address and HTML for this board', embed.open && embed.link.startsWith(`${origin}/view.html#d=`) && embed.code.startsWith('<iframe src="'), JSON.stringify(embed).slice(0, 200));
  await capture?.('embed-dialog');
  await js(`(() => { document.getElementById('embed-live').click(); const u = document.getElementById('embed-url'); u.value = 'https://github.com/you/p/blob/main/b.schematica.json'; u.dispatchEvent(new Event('input')); })(); true`);
  await sleep(100);
  check('a board file on GitHub is addressed as the file itself', (await js(`document.getElementById('embed-link').value`)).endsWith('view.html#src=https%3A%2F%2Fraw.githubusercontent.com%2Fyou%2Fp%2Fmain%2Fb.schematica.json'));
  await js(`document.getElementById('embed-close').click(); true`);

  const { nodes, ...rest } = store.doc;
  let file = JSON.stringify(store.doc), served = 0;
  const other = createServer((req, res) => {
    if (req.url === '/board.json') { served++; res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(file); return; }
    if (req.url === '/private.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(file); return; }
    const at = decodeURIComponent(req.url.slice(2));
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><title>Wiki</title><body style="margin:0;height:3000px"><iframe id="v" src="${at.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" width="900" height="520" style="border:0"></iframe>`);
  });
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  const wiki = `http://127.0.0.1:${other.address().port}`;
  // The app's own server, as deployed: whether a page may be framed is its say.
  const app = createAppServer({ release: 'a'.repeat(40) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${app.address().port}`;
  // Chrome keeps the sealed frame in a process of its own, with an address of
  // its own for the debugger; the viewer around it is in the page's own tree.
  const evaluate = async (ask, params) => (await ask('Runtime.evaluate', { returnByValue: true, awaitPromise: true, ...params })).result?.result?.value;
  const inFrame = async (match, expression) => {
    const list = [], walk = (t) => { list.push(t.frame); for (const c of t.childFrames || []) walk(c); };
    walk((await send('Page.getFrameTree')).result.frameTree);
    const frame = list.find(match);
    if (frame) return evaluate(send, { expression, contextId: (await send('Page.createIsolatedWorld', { frameId: frame.id })).result.executionContextId });
    const target = (await targets()).find((t) => t.type === 'iframe' && match(t));
    if (!target) return undefined;
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    try {
      return await evaluate((method, params) => new Promise((ok) => {
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) ok(m); };
        ws.send(JSON.stringify({ id: 1, method, params }));
      }), { expression });
    } finally { ws.close(); }
  };
  const drawing = (f) => f.url === 'about:srcdoc', viewer = (f) => f.url.includes('/view.html');
  const until = async (match, expression) => { for (let i = 0; i < 100; i++) { const v = await inFrame(match, expression).catch(() => null); if (v) return v; await sleep(100); } return null; };
  try {
    await send('Page.navigate', { url: `${wiki}/?${encodeURIComponent(embed.link.replace(origin, site) + '&theme=light')}` });
    const shown = await until(drawing, `document.querySelectorAll('svg .node').length && ({ nodes: document.querySelectorAll('svg .node').length, cls: document.body.className, title: document.querySelector('h1').textContent, link: document.getElementById('open-editor').href, search: getComputedStyle(document.getElementById('search').parentElement).display, store: (() => { try { return !!localStorage; } catch { return 'blocked'; } })() })`);
    check('another site can show the board, drawn in a sealed frame', shown?.nodes === 2 && shown.cls === 'embed framed' && shown.title === 'Exchange checks' && shown.search === 'none' && shown.store === 'blocked' && shown.link.startsWith(`${site}/index.html#d=`), JSON.stringify(shown)?.slice(0, 300));
    await capture?.('embedded');
    const box = () => inFrame(drawing, `document.querySelector('main svg').getAttribute('viewBox')`);
    const before = await box();
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 400, y: 300, deltaX: 0, deltaY: 200 });
    await sleep(300);
    check('the wheel scrolls the document, not the board', await box() === before && await js(`scrollY > 0`));
    await js(`scrollTo(0, 0); true`);
    await inFrame(drawing, `document.getElementById('zoom-in').click(); true`);
    check('the zoom buttons work', Number((await box()).split(' ')[2]) < Number(before.split(' ')[2]));
    await inFrame(drawing, `document.getElementById('next').click(); true`);
    await sleep(100);
    const story = await inFrame(drawing, `document.getElementById('caption').textContent`);
    check('the story plays in it', story === 'The controller', story);
    await send('Page.navigate', { url: `${wiki}/?${encodeURIComponent(`${site}/view.html#src=${encodeURIComponent(`${wiki}/board.json`)}`)}` });
    const live = await until(drawing, `document.querySelectorAll('svg .node').length`);
    file = JSON.stringify({ ...rest, wires: [], journey: [], nodes: nodes.slice(0, 1) });
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `${wiki}/?${encodeURIComponent(`${site}/view.html#src=${encodeURIComponent(`${wiki}/board.json`)}`)}` });
    const later = await until(drawing, `document.querySelectorAll('svg .node').length`);
    check('a board file on the web is read again each time', live === 2 && later === 1 && served === 2, JSON.stringify({ live, later, served }));
    await send('Page.navigate', { url: `${wiki}/?${encodeURIComponent(`${site}/view.html#src=${encodeURIComponent(`${wiki}/private.json`)}`)}` });
    const refused = await until(viewer, `/could not be read/.test(document.getElementById('view-status').textContent)`);
    check('a file that may not be read says so', refused === true);
    await send('Page.navigate', { url: `${wiki}/?${encodeURIComponent(`${site}/index.html`)}` });
    await sleep(800);
    const top = await js(`document.getElementById('v') !== null`);
    check('the editor itself still refuses to be framed', top && await inFrame((f) => f.url.includes('/index.html'), `!!document.getElementById('canvas')`).catch(() => false) !== true);
  } finally { for (const s of [other, app]) { s.close(); s.closeAllConnections(); } }

  // ---- Comments ----
  store.apply((d) => { d.engineering = { reviews: [{ id: 'r1', revisionId: 'x', revisionFingerprint: 'f', title: 'First look', author: 'Ann', at: new Date().toISOString(), status: 'draft', comments: [] }] }; });
  store.apply((d) => { addComment(d, 'r1', { author: 'Ann', text: 'Which address?', targetType: 'node', target: air }); addComment(d, 'r1', { author: 'Bo', text: 'Range is enough?', targetType: 'node', target: air }); });
  await load(store.doc, 2);
  const mark = await js(`(() => { const m = document.querySelectorAll('#canvas .comment-mark'); return { n: m.length, text: m[0]?.querySelector('text').textContent, name: m[0]?.getAttribute('aria-label') }; })()`);
  check('open comments show as a number on their part', mark.n === 1 && mark.text === '2' && mark.name === '2 open comments', JSON.stringify(mark));
  const spot = await center('#canvas .comment-mark path');
  await click(spot.x, spot.y);
  await sleep(150);
  const thread = await js(`(() => { const b = document.getElementById('comment-thread'); return { open: !b.hidden, items: b.querySelectorAll('li').length, text: b.textContent, selected: document.querySelectorAll('#canvas .node.sel, #canvas .node.selected').length }; })()`);
  check('the marker opens the thread', thread.open && thread.items === 2 && thread.text.includes('Which address?'), JSON.stringify(thread));
  await capture?.('comments');
  await js(`(() => { const f = document.querySelector('#comment-thread form'); f.elements.author.value = 'Cy'; f.elements.text.value = 'It is 0x76'; f.requestSubmit(); })(); true`);
  await sleep(120);
  check('a reply joins the thread and the count', await count('#comment-thread li') === 3 && await js(`document.querySelector('#canvas .comment-mark text').textContent`) === '3');
  for (let i = 0; i < 3; i++) { await js(`document.querySelector('#comment-thread li:not(.resolved) [data-resolve]').click(); true`); await sleep(60); }
  check('resolving the last one removes the marker', await count('#canvas .comment-mark') === 0 && await count('#comment-thread li.resolved') === 3);
  await key('Escape', 'Escape', 27);
  check('Escape closes the thread', await js(`document.getElementById('comment-thread').hidden && document.activeElement.id === 'canvas'`));
  await js(`document.getElementById('undo').click(); true`);
  await sleep(100);
  await js(`document.querySelector('#canvas .comment-mark').focus(); true`);
  await key('Enter', 'Enter', 13);
  await sleep(120);
  check('the marker works from the keyboard', await js(`!document.getElementById('comment-thread').hidden`));
  await js(`document.querySelector('[data-review-open]').click(); true`);
  await sleep(200);
  check('the thread leads to Review', await js(`document.getElementById('engineering-dialog').open && document.getElementById('engineering-dialog').dataset.section === 'comments' && document.getElementById('comment-thread').hidden`));
  await js(`document.querySelector('#engineering-dialog [data-action=close]').click(); document.getElementById('btn-lang').click(); document.getElementById('btn-text').click(); true`);
  await sleep(150);
  check('the new controls are translated', await js(`document.getElementById('text-heading').textContent === '从文本生成板图' && document.getElementById('export-embed-go').textContent === '嵌入…'`));
  await js(`document.querySelector('#text-dialog [data-close]').click(); document.getElementById('btn-lang').click(); true`);
}

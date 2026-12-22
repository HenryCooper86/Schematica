// The overview page: the bench plugs two real parts together and answers with
// the editor's check, by itself, by dragging and from the keyboard; the story
// follows the scroll; the recordings share one screen; the parts wall can be
// searched and the shelf opens an example; the map plays a scenario and
// explains an item. All of it follows the language, fits a phone and holds
// still for reduced motion. Reading the overview never touches the working
// board.
export async function runWelcomeChecks({ send, js, check, origin, sleep, waitFor }) {
  const open = async () => {
    await send('Page.navigate', { url: origin + '/welcome.html' });
    await waitFor(`document.readyState === 'complete' && !!document.querySelector('.bench-plug')`, { tries: 80, settle: true });
  };
  const state = (want) => waitFor(`document.getElementById('bench').dataset.state === '${want}'`, { tries: 100, settle: true });
  await open();
  // Read here, not before: the editor this page replaces saves as it closes.
  const before = await js(`localStorage.getItem('schematica.autosave')`);
  await state('clash');
  const first = await js(`({ state: document.getElementById('bench').dataset.state, answer: document.querySelector('.bench-answer')?.textContent, sources: [...document.querySelectorAll('.volts-row a')].map(a => a.textContent + ' ' + a.href) })`);
  check('left alone, the bench plugs in and the 5 V controller does not fit the 3.3 V sensor', first.state === 'clash' && first.answer === 'They do not fit' && first.sources.length === 2 && first.sources[1].startsWith('BME280 https://'), JSON.stringify(first));

  await js(`[...document.querySelectorAll('[data-side="b"] .bench-picks button')].find(b => b.textContent.startsWith('TMP117')).click(); true`);
  await state('fits');
  check('changing the part asks the check again: the TMP117 takes a 5 V bus', await js(`document.querySelector('.bench-answer').textContent === 'They fit' && document.querySelector('.bench-why').textContent.includes('5\u00a0V')`));

  // Pull the plug out, then drag it back by its socket.
  await sleep(700);
  const spot = (selector) => js(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const drag = async (from, to) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 6; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + (to.x - from.x) * i / 6, y: from.y + (to.y - from.y) * i / 6, button: 'left', buttons: 1 });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1 });
  };
  const socket = await spot('[data-side="b"] .bench-port');
  await drag(await spot('.bench-plug'), { x: socket.x - 330, y: socket.y + 90 });
  await state('loose');
  const pulled = await js(`document.getElementById('bench').dataset.state`);
  await sleep(900);
  await drag(await spot('.bench-plug'), { x: socket.x - 20, y: socket.y + 12 });
  await state('fits');
  check('the cable can be pulled out and dragged back in', pulled === 'loose' && await js(`document.getElementById('bench').dataset.state === 'fits'`), pulled);
  await sleep(500);
  await js(`document.querySelector('.bench-plug').focus(); true`);
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await state('loose');
  check('the cable answers the keyboard and says what a press does', await js(`document.getElementById('bench').dataset.state === 'loose' && document.querySelector('.bench-plug').getAttribute('aria-label') === 'Plug the cable in'`));

  // The story: the board is drawn near the section and the scroll drives it.
  const toStep = async (n) => {
    await js(`(() => { const r = document.querySelectorAll('.story-step')[${n}].getBoundingClientRect(); scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2); return true; })()`);
    await sleep(250);
    return js(`({ phase: document.getElementById('story').dataset.phase, lit: document.querySelectorAll('.story-board .layer-nodes > g.reached').length, view: document.querySelector('.story-board svg')?.getAttribute('viewBox') })`);
  };
  await js(`document.getElementById('story').scrollIntoView(); true`);
  await waitFor(`document.querySelectorAll('.story.ready .story-step').length === 5`, { tries: 80, settle: true });
  const start = await toStep(0), one = await toStep(1), three = await toStep(3), fix = await toStep(4), back = await toStep(1);
  check('scrolling moves the camera and lights the attack step by step', start.phase === 'intro' && start.lit === 0 && one.phase === 'attack' && one.lit === 2 && three.lit === 8 && fix.phase === 'fix' && new Set([start.view, one.view, three.view, fix.view]).size === 4, JSON.stringify([start, one, three, fix]));
  check('scrolling back rewinds the story', JSON.stringify(back) === JSON.stringify(one), JSON.stringify([one, back]));

  await js(`document.getElementById('show-tab-incident').click(); true`);
  check('the recordings share one screen', await js(`[...document.querySelectorAll('.show-screen figure')].filter(f => !f.hidden).map(f => f.id).join() === 'show-incident' && document.getElementById('show-tab-incident').getAttribute('aria-selected') === 'true'`));

  await js(`document.getElementById('parts').scrollIntoView(); true`);
  const parts = await js(`(async () => Object.keys((await import('/src/palette.js')).PARTS).length)()`);
  await waitFor(`document.querySelectorAll('.parts-wall li').length === ${parts}`, { tries: 80, settle: true });
  await js(`(() => { const input = document.querySelector('.parts-find input'); input.value = 'firewall'; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const found = await js(`({ all: document.querySelectorAll('.parts-wall li').length, hits: [...document.querySelectorAll('.parts-wall li.hit')].map(li => li.dataset.kind), says: document.querySelector('.parts-says').textContent })`);
  check('the wall holds every part and a search lights the matches', found.all === parts && found.hits.includes('firewall') && found.hits.length < 10 && found.says.includes('of ' + parts), JSON.stringify(found));

  await js(`document.getElementById('shelf').scrollIntoView(); true`);
  const boards = await js(`(async () => (await import('/src/examples.js')).EXAMPLES.length)()`);
  await waitFor(`document.querySelectorAll('.shelf-row li').length === ${boards} && document.querySelector('.shelf-row img').naturalWidth > 0`, { tries: 100, settle: true });
  check('the shelf draws the examples, one link each', await js(`document.querySelectorAll('.shelf-row a[data-example]').length === ${boards} && document.querySelector('.shelf-row img').naturalWidth > 0`));
  const aimed = await js(`(async () => { const link = document.querySelector('.shelf-row a[data-example]'); link.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); for (let i = 0; i < 40 && !link.dataset.ready; i++) await new Promise(r => setTimeout(r, 50)); const { decodeShare } = await import('/src/share.js'); const { EXAMPLES } = await import('/src/examples.js'); return JSON.parse(await decodeShare(link.href.split('#')[1])).title === EXAMPLES.find(e => e.id === link.dataset.example).doc.title; })()`);
  check('a link on the shelf carries its board, so it opens in a new tab too', aimed === true, String(aimed));
  await js(`document.querySelector('.shelf-groups [data-group="Network"]').click(); true`);
  const network = await js(`(async () => (await import('/src/examples.js')).EXAMPLES.filter(e => e.group === 'Network').length)()`);
  check('the shelf can be narrowed to one kind of board', await js(`document.querySelectorAll('.shelf-row li').length === ${network}`));

  await js(`document.getElementById('welcome-flow').scrollIntoView(); true`);
  await js(`document.querySelector('[data-scenario="kicad"]').click(); true`);
  await sleep(2600);
  const flow = await js(`(() => {
    const map = document.querySelector('.flow-map').getBoundingClientRect();
    const paths = [...document.querySelectorAll('.flow-path')].map(p => p.getBBox());
    return { lit: [...document.querySelectorAll('.flow-item.lit')].map(b => b.dataset.item), paths: paths.length, inside: paths.every(b => b.y >= -2 && b.y + b.height <= map.height + 2 && b.x >= -2 && b.x + b.width <= map.width + 30), pressed: document.querySelector('[data-scenario="kicad"]').getAttribute('aria-pressed') };
  })()`);
  check('a scenario lights its path through the map, drawn where the items are', flow.lit.includes('kicad') && flow.lit.includes('store') && flow.paths >= 1 && flow.inside && flow.pressed === 'true', JSON.stringify(flow));

  const pause = await js(`(async () => { const tour = document.querySelector('.flow-tour'), at = () => document.querySelector('.flow-kicker').textContent, playing = tour.textContent; tour.click(); const held = at(); await new Promise(r => setTimeout(r, 2500)); return { playing, paused: tour.textContent, still: at() === held, packets: document.querySelectorAll('.flow-packet').length }; })()`);
  check('the tour can be paused and then stands still', pause.playing === 'Pause the tour' && pause.paused === 'Play the tour' && pause.still && pause.packets === 0, JSON.stringify(pause));

  await js(`document.querySelector('.flow-item[data-item="interfaces"]').click(); true`);
  const item = await js(`({ title: document.querySelector('.flow-card-title').textContent, files: [...document.querySelectorAll('.flow-files a')].map(a => a.href), pressed: document.querySelectorAll('.flow-scenario[aria-pressed="true"]').length })`);
  check('pressing an item explains it and links the files that do the work', item.title === 'Interfaces and known values' && item.files.some(href => href.endsWith('/blob/main/src/interface-checks.js')) && item.pressed === 0, JSON.stringify(item));

  await js(`document.getElementById('btn-lang').click(); true`);
  await sleep(200);
  const zh = await js(`({ column: document.querySelector('.flow-col-title').textContent, card: document.querySelector('.flow-card-title').textContent, answer: document.querySelector('.bench-answer').textContent, step: document.querySelectorAll('.story-step h3')[3].textContent })`);
  check('the map, the bench and the story follow the language', zh.column === '导入' && zh.card === '接口与已知值' && zh.answer === '插上试试' && zh.step !== 'Fix', JSON.stringify(zh));
  await js(`document.getElementById('btn-lang').click(); true`);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  check('the overview fits a phone without sideways scrolling', await js(`document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('.flow-item[data-item="pr"]').getBoundingClientRect().right <= innerWidth + 1`));
  await send('Emulation.clearDeviceMetricsOverride');

  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await open();
  await state('clash');
  const calm = await js(`({ answer: document.querySelector('.bench-answer').textContent, controls: document.querySelector('.show-screen video').controls, running: document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.transitionProperty || a.effect?.target?.getAttribute('class') || 'script') })`);
  check('with reduced motion the bench answers at once and nothing moves by itself', calm.answer === 'They do not fit' && calm.controls && calm.running.length === 0, JSON.stringify(calm));
  await js(`document.getElementById('story').scrollIntoView(); true`);
  await waitFor(`document.querySelectorAll('.story.ready .story-step').length === 5`, { tries: 80, settle: true });
  const [still, lit] = [await toStep(0), await toStep(3)];
  check('with reduced motion the story keeps its camera still and lights the steps', still.view === lit.view && lit.lit === 8, JSON.stringify([still, lit]));
  await send('Emulation.setEmulatedMedia', { features: [] });

  const after = await js(`localStorage.getItem('schematica.autosave')`);
  check('reading the overview leaves the working board untouched', after === before);
  // Leave the browser on the editor for the checks that follow.
  await send('Page.navigate', { url: origin + '/' });
  await waitFor(`document.readyState === 'complete' && !!document.getElementById('btn-assistant')`, { tries: 80, settle: true });
}

// The overview page: its live board draws real examples with the renderer
// and runs their finales, a part under the pointer traces its wires, the map
// of how the parts fit together plays a scenario and explains an item, and
// all of it follows the language, fits a phone and holds still for reduced
// motion. Reading the overview never touches the working board.
export async function runWelcomeChecks({ send, js, check, origin, sleep, waitFor }) {
  const open = async () => {
    await send('Page.navigate', { url: origin + '/welcome.html' });
    await waitFor(`document.readyState === 'complete' && !!document.querySelector('.welcome-live')`, { tries: 80, settle: true });
  };
  const before = await js(`localStorage.getItem('schematica.autosave')`);
  await open();
  const rover = await js(`(async () => (await import('/src/examples.js')).EXAMPLES.find(e => e.id === 'rover').doc.nodes.length)()`);
  await waitFor(`document.querySelectorAll('.welcome-live.live-ready .live-board svg .layer-nodes > g').length === ${rover}`, { tries: 80, settle: true });
  check('the live board draws the hardware example with the editor\'s renderer', await js(`document.querySelectorAll('.live-board svg .layer-nodes > g').length === ${rover} && document.querySelector('.live-title').textContent === 'Autonomous Rover'`));

  await waitFor(`document.querySelectorAll('.live-finding').length === 3`, { tries: 120, settle: true });
  const checked = await js(`({ findings: document.querySelectorAll('.live-finding').length, rings: document.querySelectorAll('.live-fx .live-ring').length, count: document.querySelector('.live-count').textContent, head: document.querySelector('.live-head')?.textContent })`);
  check('the hardware board runs Check: three warnings listed, counted and ringed on their parts', checked.findings === 3 && checked.rings >= 3 && checked.count === '3' && checked.head === '3 warnings', JSON.stringify(checked));

  const card = await js(`(() => { const r = document.querySelector('.live-board .layer-nodes > g[data-id="n3"] .card').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: card.x, y: card.y });
  await sleep(150);
  const traced = await js(`({ tip: !document.querySelector('.live-tip').hidden && document.querySelector('.live-tip').textContent, trace: document.querySelector('.live-board svg').classList.contains('live-trace'), lit: document.querySelectorAll('.live-board .layer-wires > g.on').length })`);
  check('pointing at a card names it and traces its wires', typeof traced.tip === 'string' && traced.tip.includes('Rover MCU') && traced.trace && traced.lit > 0, JSON.stringify(traced));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 });

  await js(`document.querySelector('[data-live="log4shell-cve"]').click(); true`);
  const steps = await js(`(async () => (await import('/src/examples.js')).EXAMPLES.find(e => e.id === 'log4shell-cve').doc.journey.length)()`);
  await waitFor(`document.querySelectorAll('.live-steps button').length === ${steps}`, { tries: 100, settle: true });
  await js(`document.querySelectorAll('.live-steps button')[2].click(); true`);
  await sleep(100);
  const presented = await js(`({ finale: document.querySelector('.welcome-live').dataset.finale, selected: document.querySelector('[data-live="log4shell-cve"]').getAttribute('aria-selected'), kicker: document.querySelector('.live-kicker').textContent, pressed: document.querySelectorAll('.live-steps button')[2].getAttribute('aria-pressed'), link: document.querySelector('.live-open').dataset.example })`);
  check('the security board plays its story and a step can be picked', presented.finale === 'present' && presented.selected === 'true' && presented.kicker.includes(`step 3 of ${steps}`) && presented.pressed === 'true' && presented.link === 'log4shell-cve', JSON.stringify(presented));

  await js(`document.getElementById('welcome-flow').scrollIntoView(); true`);
  await js(`document.querySelector('[data-scenario="kicad"]').click(); true`);
  await sleep(2600);
  const flow = await js(`(() => {
    const map = document.querySelector('.flow-map').getBoundingClientRect();
    const paths = [...document.querySelectorAll('.flow-path')].map(p => p.getBBox());
    return { lit: [...document.querySelectorAll('.flow-item.lit')].map(b => b.dataset.item), paths: paths.length, inside: paths.every(b => b.y >= -2 && b.y + b.height <= map.height + 2 && b.x >= -2 && b.x + b.width <= map.width + 30), pressed: document.querySelector('[data-scenario="kicad"]').getAttribute('aria-pressed') };
  })()`);
  check('a scenario lights its path through the map, drawn where the items are', flow.lit.includes('kicad') && flow.lit.includes('store') && flow.paths >= 1 && flow.inside && flow.pressed === 'true', JSON.stringify(flow));

  await js(`document.querySelector('.flow-item[data-item="interfaces"]').click(); true`);
  const item = await js(`({ title: document.querySelector('.flow-card-title').textContent, files: [...document.querySelectorAll('.flow-files a')].map(a => a.href), pressed: document.querySelectorAll('.flow-scenario[aria-pressed="true"]').length })`);
  check('pressing an item explains it and links the files that do the work', item.title === 'Interfaces and known values' && item.files.some(href => href.endsWith('/blob/main/src/interface-checks.js')) && item.pressed === 0, JSON.stringify(item));

  await js(`document.getElementById('btn-lang').click(); true`);
  await sleep(200);
  const zh = await js(`({ column: document.querySelector('.flow-col-title').textContent, card: document.querySelector('.flow-card-title').textContent, tab: document.querySelector('[data-live="rover"]').textContent, board: document.querySelector('.live-board svg')?.getAttribute('aria-label') })`);
  check('the map and the live board follow the language', zh.column === '导入' && zh.card === '接口与已知值' && zh.tab !== 'Hardware' && zh.board.startsWith('实时板图'), JSON.stringify(zh));
  await js(`document.getElementById('btn-lang').click(); true`);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  check('the overview fits a phone without sideways scrolling', await js(`document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector('.flow-item[data-item="pr"]').getBoundingClientRect().right <= innerWidth + 1`));
  await send('Emulation.clearDeviceMetricsOverride');

  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await open();
  await waitFor(`document.querySelectorAll('.live-finding').length === 3`, { tries: 50, settle: true });
  const calm = await js(`({ findings: document.querySelectorAll('.live-finding').length, faded: [...document.querySelectorAll('.live-board .layer-nodes > g')].filter(g => getComputedStyle(g).opacity !== '1').length, traces: !!document.querySelector('.welcome-traces'), running: document.getAnimations().filter(a => a.playState === 'running' && !(a instanceof CSSTransition)).map(a => a.animationName || a.effect?.target?.getAttribute('class') || 'script') })`);
  check('with reduced motion the board is shown complete and nothing moves by itself', calm.findings === 3 && calm.faded === 0 && !calm.traces && calm.running.length === 0, JSON.stringify(calm));
  await send('Emulation.setEmulatedMedia', { features: [] });

  check('reading the overview leaves the working board untouched', await js(`localStorage.getItem('schematica.autosave')`) === before);
  // Leave the browser on the editor for the checks that follow.
  await send('Page.navigate', { url: origin + '/' });
  await waitFor(`document.readyState === 'complete' && !!document.getElementById('btn-assistant')`, { tries: 80, settle: true });
}

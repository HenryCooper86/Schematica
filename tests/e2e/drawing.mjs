// Quick add, folding a zone, the outline and Tidy board, on a small board of
// two sensors in a zone and a controller outside it.
import { Store, newDoc, addNode, addWire, addZone } from '../../src/state.js';
import { encodeShare } from '../../src/share.js';

export async function runDrawingChecks({ js, key, check, sleep, send, origin, waitFor, center, click, drag, capture }) {
  const store = new Store(newDoc('Drawing checks'));
  const mcu = addNode(store, 'mcu', 640, 160), air = addNode(store, 'temp', 260, 140), imu = addNode(store, 'imu', 260, 300);
  const zone = addZone(store, { x: 210, y: 90, w: 220, h: 340 }, 'Sensors');
  const out = addWire(store, 'i2c', { node: mcu, port: 'i2c' }, { node: air, port: 'i2c' });
  addWire(store, 'i2c', { node: air, port: 'i2c' }, { node: imu, port: 'i2c' });
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${origin}/#${await encodeShare(store.doc)}` });
  await waitFor(`document.querySelectorAll('#canvas .node').length === 3 && !document.getElementById('btn-tidy').disabled`, { tries: 200, label: 'the drawing board did not open:' });
  await js(`document.getElementById('zoom-reset').click(); true`);
  await sleep(300);
  const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const undo = () => js(`document.getElementById('undo').click(); true`);

  // ---- Quick add ----
  const canvas = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { x: r.x, y: r.y }; })()`);
  const pin = await center(`#canvas .portg[data-node="${mcu}"][data-port="spi"] .port`);
  await click(pin.x, pin.y);
  await sleep(80);
  check('a click on a pin opens no list', await js(`document.getElementById('quick-add').hidden`));
  await drag(pin.x, pin.y, canvas.x + 860, canvas.y + 480);
  await sleep(120);
  const list = await js(`(() => { const b = document.getElementById('quick-add'); return { open: !b.hidden, focus: document.activeElement === b.querySelector('input'), n: b.querySelectorAll('[role="option"]').length, spi: [...b.querySelectorAll('.bus-chip')].every(c => c.textContent === 'SPI'), draft: !!document.querySelector('#canvas .layer-overlay path') }; })()`);
  check('a wire let go over empty canvas lists the parts that fit its pin', list.open && list.focus && list.n > 3 && list.spi && list.draft, JSON.stringify(list));
  await capture?.('quick-add');
  await key('Escape', 'Escape', 27);
  check('Escape closes the list and drops the wire', await js(`document.getElementById('quick-add').hidden && !document.querySelector('#canvas .layer-overlay path')`));
  await drag(pin.x, pin.y, canvas.x + 860, canvas.y + 480);
  await sleep(120);
  await key('ArrowDown', 'ArrowDown', 40);
  await key('Enter', 'Enter', 13);
  await sleep(200);
  const added = await js(`({ nodes: document.querySelectorAll('#canvas .node').length, wires: document.querySelectorAll('#canvas .wire').length, bad: document.querySelectorAll('#canvas .wire.invalid').length, focus: document.activeElement.id })`);
  check('choosing a part adds it wired and returns to the canvas', added.nodes === 4 && added.wires === 3 && !added.bad && added.focus === 'canvas', JSON.stringify(added));
  await key('Tab', 'Tab', 9);
  await sleep(120);
  check('Tab from the new part opens the list for it', await js(`!document.getElementById('quick-add').hidden`));
  await key('Escape', 'Escape', 27);
  await undo();
  await sleep(100);
  check('the part and its wire are one undo step', await count('#canvas .node') === 3 && await count('#canvas .wire') === 2);
  await js(`document.getElementById('canvas').focus(); true`);
  await key('Escape', 'Escape', 27);
  await key('Tab', 'Tab', 9);
  check('with nothing selected Tab leaves the canvas', await js(`document.getElementById('quick-add').hidden && document.activeElement.id !== 'canvas'`));

  // ---- Fold ----
  const toggle = await center(`#canvas [data-fold="${zone}"] rect`);
  await click(toggle.x, toggle.y);
  await sleep(200);
  const folded = await js(`(() => { const card = document.querySelector('#canvas .node[data-id="${zone}"]'); return { card: !!card, text: card?.textContent, nodes: document.querySelectorAll('#canvas .node').length, wires: [...document.querySelectorAll('#canvas .wire')].map(w => w.dataset.id), bad: document.querySelectorAll('#canvas .wire.invalid').length }; })()`);
  check('folding a zone draws one card with its outside wire', folded.card && folded.text.includes('2 parts') && folded.nodes === 2 && folded.wires.join() === out && !folded.bad, JSON.stringify(folded));
  await capture?.('folded');
  await js(`document.getElementById('btn-bom').click(); true`);
  await sleep(100);
  check('the BOM still lists the parts inside', await js(`document.getElementById('bom-dialog').querySelectorAll('tbody tr').length >= 3`));
  await js(`document.getElementById('bom-close').click(); true`);
  await js(`document.getElementById('btn-explore').click(); true`);
  await sleep(100);
  await js(`document.querySelector('#explore-results [data-node-id="${air}"]').click(); true`);
  await sleep(200);
  check('selecting a part inside from the outline opens the zone', await count('#canvas .node') === 3);
  await js(`document.getElementById('explore-panel').hidden || document.getElementById('explore-close').click(); document.getElementById('canvas').focus(); true`);
  await key('Escape', 'Escape', 27);
  await sleep(150);
  check('clearing the selection folds it again', await count('#canvas .node') === 2);
  const card = await center(`#canvas .node[data-id="${zone}"] .card`);
  await drag(card.x, card.y, card.x + 48, card.y + 80);
  await sleep(150);
  await key('.', 'Period', 190);
  await sleep(150);
  const moved = await js(`['${air}','${imu}'].map(id => document.querySelector('#canvas .node[data-id="'+id+'"]')?.getAttribute('transform'))`);
  const [a, b] = moved.map((t) => (/translate\((\S+) (\S+)\)/.exec(t || '') || []).slice(1).map(Number));
  check('dragging the card moves what is inside, and the key opens it', !!a && !!b && a[0] > 290 && a[1] > 200 && b[0] === a[0] && b[1] - a[1] === 160, JSON.stringify(moved));

  // ---- Outline ----
  await js(`document.getElementById('btn-explore').click(); true`);
  await sleep(100);
  const outline = await js(`(() => { const d = document.querySelector('#explore-results details'); return { zone: d.querySelector('summary').textContent, parts: [...d.querySelectorAll('[data-node-id]')].map(b => b.dataset.nodeId), links: document.querySelector('#explore-results [data-node-id="${mcu}"]').textContent }; })()`);
  check('the outline groups parts by zone and names their connections', outline.zone === 'Sensors 2' && outline.parts.join() === [air, imu].join() && outline.links.includes('I2C → '), JSON.stringify(outline));
  await capture?.('outline');
  await js(`document.querySelector('#explore-results .outline-rename').click(); document.activeElement.value = 'Cabin air'; true`);
  await key('Enter', 'Enter', 13);
  await sleep(120);
  check('a part is renamed in the outline', await js(`document.querySelector('#canvas .node[data-id="${air}"]').textContent.includes('Cabin air') && document.activeElement.dataset.nodeId === '${air}'`));
  await js(`document.getElementById('explore-close').click(); true`);

  // ---- Tidy ----
  const spots = () => js(`[...document.querySelectorAll('#canvas .node')].map(n => n.getAttribute('transform')).join()`);
  const before = await spots();
  await js(`document.getElementById('btn-tidy').click(); true`);
  await sleep(200);
  check('Tidy board previews without moving anything', await js(`document.getElementById('tidy-dialog').open && document.querySelectorAll('#tidy-preview svg').length === 2`) && await spots() === before);
  await capture?.('tidy');
  await js(`document.getElementById('tidy-apply').click(); true`);
  await sleep(200);
  check('applying it moves the parts', await spots() !== before);
  await undo();
  await sleep(100);
  check('tidying is one undo step', await spots() === before);
  await js(`document.getElementById('btn-lang').click(); document.getElementById('btn-tidy').click(); true`);
  await sleep(150);
  check('the new controls are translated', await js(`document.getElementById('tidy-heading').textContent === '整理板图' && document.getElementById('outline-copy').textContent === '复制为 Markdown'`));
  await js(`document.getElementById('tidy-cancel').click(); document.getElementById('btn-lang').click(); true`);
}

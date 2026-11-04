// The DOM-less half of the panel fixes: the selector that finds a control
// again after its panel is rebuilt, and the props label/control pairing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { focusSelector, onPress } from '../src/ui/press.js';
import { propField, lockField, alignGroup, clampGap, createPropsPanel, swatchName, swatchButton, ACCENT_SWATCHES } from '../src/ui/props.js';
import { alignAbility } from '../src/align.js';
import { Store, addNode, addWire } from '../src/state.js';
import { initI18n, setLang } from '../src/i18n.js';

function panelButton(t) {
  const descriptors = ['window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  const win = new EventTarget(), button = new EventTarget();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null } });
  t.after(() => {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const pointer = (target, type, pointerId) => {
    const event = new Event(type);
    Object.assign(event, { button: 0, pointerId });
    target.dispatchEvent(event);
  };
  return { win, button, pointer };
}

test('a cancelled panel press does not disable subsequent keyboard activation', async t => {
  const { win, button, pointer } = panelButton(t);
  let activations = 0;
  onPress(button, () => activations++);
  pointer(button, 'pointerdown', 1);
  pointer(win, 'pointercancel', 1);
  await new Promise(resolve => setTimeout(resolve, 0));
  button.dispatchEvent(new Event('click'));
  assert.equal(activations, 2);
});

test('another pointer cannot release panel click suppression before the owner finishes', async t => {
  const { win, button, pointer } = panelButton(t);
  let activations = 0;
  onPress(button, () => activations++);
  pointer(button, 'pointerdown', 1);
  pointer(button, 'pointerdown', 2);
  assert.equal(activations, 1, 'a second pointer cannot activate the same button again');
  pointer(win, 'pointerup', 2);
  await new Promise(resolve => setTimeout(resolve, 0));
  button.dispatchEvent(new Event('click'));
  assert.equal(activations, 1, 'the owner still has an active press');
  pointer(win, 'pointerup', 1);
  button.dispatchEvent(new Event('click'));
  assert.equal(activations, 1, 'the compatibility click must not activate twice');
  await new Promise(resolve => setTimeout(resolve, 0));
  button.dispatchEvent(new Event('click'));
  assert.equal(activations, 2, 'keyboard activation works after release');
});

// Bind the actual panel handlers without replacing a control on document edits.
function panelInput(t, store, dataset, value) {
  const listeners = new Map();
  const input = { dataset, value, addEventListener: (event, fn) => listeners.set(event, fn) };
  const selector = `[data-${Object.keys(dataset)[0]}]`;
  const props = { contains: () => false, classList: { toggle() {} },
    querySelector: () => null, querySelectorAll: query => query === selector ? [input] : [] };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    activeElement: null,
    getElementById: id => id === 'props' ? props : id === 'journey-panel' ? { hidden: true } : null,
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor);
    else delete globalThis.document;
  });
  createPropsPanel({ store }).render();
  return { input, change: () => listeners.get('change')() };
}

test('clearing a default swimlane label restores the input without a document change', t => {
  const store = new Store();
  store.doc.zones.push({ id: 'lane', kind: 'swimlane', label: 'Work', lanes: ['Lane 1'] });
  store.selection.add('lane');
  let changes = 0;
  store.subscribe(() => changes++);
  const { input, change } = panelInput(t, store, { lane: '0' }, 'Lane 1');
  input.value = '';
  change();
  assert.equal(input.value, 'Lane 1');
  assert.deepEqual(store.doc.zones[0].lanes, ['Lane 1']);
  assert.equal(changes, 0);
  assert.equal(store.undoStack.length, 0);
});

test('unchanged part numbers show their normalized text without notifying document subscribers', t => {
  const store = new Store(), id = addNode(store, 'mcu', 0, 0);
  store.doc.nodes[0].sublabel = 'STM32';
  store.selection.add(id);
  let changes = 0;
  store.subscribe(() => changes++);
  const { input, change } = panelInput(t, store, { prop: 'sublabel' }, 'STM32');
  input.value = ' STM32 ';
  change();
  assert.equal(input.value, 'STM32');
  assert.equal(store.doc.nodes[0].sublabel, 'STM32');
  assert.equal(changes, 0);
});

test('unchanged schema fields show their trimmed text without notifying document subscribers', t => {
  const store = new Store(), id = addNode(store, 'mcu', 0, 0);
  store.doc.nodes[0].fields = { ityp: '80mA' };
  store.selection.add(id);
  let changes = 0;
  store.subscribe(() => changes++);
  const { input, change } = panelInput(t, store, { field: 'ityp' }, '80mA');
  input.value = ' 80mA ';
  change();
  assert.equal(input.value, '80mA');
  assert.deepEqual(store.doc.nodes[0].fields, { ityp: '80mA' });
  assert.equal(changes, 0);
});

// A stand-in for the element chain focusSelector walks: id, data-* attributes,
// and a parent link are all it reads.
function el(spec, ...children) {
  const { id = '', ...rest } = spec;
  const node = {
    id,
    attributes: Object.entries(rest).map(([name, value]) => ({ name, value })),
    parentElement: null,
  };
  for (const c of children) c.parentElement = node;
  return node;
}

test('focusSelector names a control by the data attributes on its way to the panel', () => {
  const button = el({ 'data-jact': 'up' });
  const step = el({ 'data-step': 's1' }, button);
  const panel = el({ id: 'journey-panel' }, step);
  assert.equal(focusSelector(button, panel), '[data-step="s1"] [data-jact="up"]');
});

test('focusSelector prefers an id and stops at the panel', () => {
  const button = el({ id: 'journey-add' });
  const panel = el({ id: 'journey-panel' }, button);
  assert.equal(focusSelector(button, panel), '#journey-add');
});

test('focusSelector returns null for a control nothing identifies', () => {
  const plain = el({ class: 'chip' });
  const panel = el({ id: 'props' }, plain);
  assert.equal(focusSelector(plain, panel), null);
});

test('focusSelector escapes quotes in a data value', () => {
  const input = el({ 'data-prop': 'la"bel' });
  const panel = el({ id: 'props' }, input);
  assert.equal(focusSelector(input, panel), '[data-prop="la\\"bel"]');
});

test('propField gives the control an id its label points at', () => {
  const html = propField('Label', '<input type="text" data-prop="label" value="x">');
  const id = /<label for="([^"]+)">/.exec(html)[1];
  assert.ok(html.includes(`id="${id}"`), html);
  assert.ok(new RegExp(`<input id="${id}" type="text"`).test(html), html);
});

test('propField pairs a select and a textarea the same way', () => {
  for (const inner of ['<select data-field="target"></select>', '<textarea data-prop="notes"></textarea>']) {
    const html = propField('Label', inner);
    const id = /<label for="([^"]+)">/.exec(html)[1];
    assert.ok(html.includes(`id="${id}"`), html);
  }
});

test('propField leaves a label alone when the markup carries no single control', () => {
  const html = propField('Color', '<div class="swatches"><button data-swatch="#fff"></button></div>');
  assert.ok(html.startsWith('<label>'), html);
  assert.ok(!html.includes('for='), html);
});

test('propField escapes the label text it interpolates', () => {
  const html = propField('<img src=x> & "q"', '<input data-prop="label">');
  assert.ok(!html.includes('<img'), html);
  assert.ok(html.includes('&lt;img src=x&gt; &amp; &quot;q&quot;'), html);
});

// The align group is built from an alignAbility() reading, so the markup can
// be checked against a selection without a canvas.
const rect = (id, x, y, extra = {}) => ({ id, x, y, w: 100, h: 60, ...extra });

test('the align group offers six align buttons and two distribute buttons', () => {
  const html = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0), rect('c', 600, 0)]), 24);
  for (const mode of ['left', 'hcenter', 'right', 'top', 'vmiddle', 'bottom']) {
    assert.ok(html.includes(`data-align="${mode}"`), mode);
  }
  assert.ok(html.includes('data-distribute="x"'), html);
  assert.ok(html.includes('data-distribute="y"'), html);
  assert.equal(html.includes('disabled'), false, 'three cards can do everything');
  assert.ok(/<svg viewBox="0 0 18 18"/.test(html), 'icons follow the inline-SVG style');
});

test('every align button carries a title and a label for a screen reader', () => {
  const html = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0)]), 24);
  const buttons = html.match(/<button class="align-btn"[^>]*>/g);
  assert.equal(buttons.length, 8);
  for (const b of buttons) {
    assert.match(b, /title="[^"]+"/, b);
    assert.match(b, /aria-label="[^"]+"/, b);
  }
});

test('a selection too small for an action disables its buttons', () => {
  const two = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0)]), 24);
  assert.equal((two.match(/disabled/g) || []).length, 2, 'both distribute buttons only');
  for (const mode of ['left', 'right']) assert.ok(!new RegExp(`data-align="${mode}"[^>]*disabled`).test(two));
  assert.ok(/data-distribute="x"[^>]*disabled/.test(two), two);
  const one = alignGroup(alignAbility([rect('a', 0, 0)]), 24);
  assert.equal((one.match(/disabled/g) || []).length, 9, 'align, distribute, and tidy are all out');
});

test('the group says when a single locked item is the anchor', () => {
  const anchored = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0), rect('p', 600, 0, { locked: true })]), 24);
  assert.ok(anchored.includes('align-hint'), anchored);
  const plain = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0)]), 24);
  assert.equal(plain.includes('align-hint'), false);
  const twoLocked = alignGroup(alignAbility([
    rect('a', 0, 0), rect('b', 300, 0), rect('p', 600, 0, { locked: true }), rect('q', 900, 0, { locked: true }),
  ]), 24);
  assert.equal(twoLocked.includes('align-hint'), false, 'two anchors name no anchor');
});

test('the tidy row shows the current gap and its label points at the field', () => {
  const html = alignGroup(alignAbility([rect('a', 0, 0), rect('b', 300, 0)]), 32);
  assert.ok(html.includes('<label for="props-tidy-gap">'), html);
  assert.ok(html.includes('id="props-tidy-gap"'), html);
  assert.ok(html.includes('value="32"'), html);
});

test('clampGap keeps the field inside its bounds and reads blank as unchanged', () => {
  assert.equal(clampGap('40'), 40);
  assert.equal(clampGap(12.6), 13);
  assert.equal(clampGap(-8), 0);
  assert.equal(clampGap(9000), 400);
  assert.equal(clampGap(''), 24);
  assert.equal(clampGap(null), 24);
  assert.equal(clampGap('abc'), 24);
  assert.equal(clampGap('', 12), 12);
});

test('lockField reads as its own state and reports it to a screen reader', () => {
  const off = lockField({ id: 'n1' });
  assert.ok(off.includes('aria-pressed="false"'), off);
  assert.ok(off.includes('>Unlocked</button>'), off);
  assert.ok(!off.includes('chip active'), off);
  const on = lockField({ id: 'n1', locked: true });
  assert.ok(on.includes('aria-pressed="true"'), on);
  assert.ok(on.includes('chip active'), on);
  assert.ok(on.includes('>Locked</button>'), on);
});

// ---- The panel in a fake document ----
// Enough of a DOM for render(): a props element that records each innerHTML,
// a journey panel that stays hidden, and controls handed back by selector so
// bind() can attach its change handlers to them.
function panelDocument(t, store) {
  const props = {
    hidden: false, paints: [], controls: new Map(), classList: { toggle() {} },
    set innerHTML(html) { this.paints.push(html); },
    get innerHTML() { return this.paints.at(-1) ?? ''; },
    contains(el) { return !!el?.inProps; },
    querySelector(sel) { return this.controls.get(sel)?.[0] ?? null; },
    querySelectorAll(sel) { return this.controls.get(sel) ?? []; },
  };
  const doc = { activeElement: null, getElementById: id => id === 'props' ? props : id === 'journey-panel' ? { hidden: true } : null };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor);
    else delete globalThis.document;
  });
  const panel = createPropsPanel({ store });
  return { props, doc, render: panel.render };
}

// A text control as the browser would hand it to the panel: focusable, and
// blur() fires its change handler the way a real blur commits a typed value.
// Nothing fires when the panel's innerHTML replaces it, as per spec.
function textControl(doc, prop, value) {
  return {
    tagName: 'INPUT', inProps: true, value, dataset: { prop }, listeners: {},
    attributes: [{ name: 'data-prop', value: prop }], parentElement: null,
    addEventListener(event, fn) { this.listeners[event] = fn; },
    focus() { doc.activeElement = this; },
    blur() { if (doc.activeElement === this) { doc.activeElement = null; this.listeners.change?.(); } },
    setSelectionRange() {},
  };
}

test('every state chip in the node panel reports its state with aria-pressed', t => {
  const store = new Store(), id = addNode(store, 'mcu', 0, 0);
  // A threat on the board makes it a threat model, so the MCU shows its
  // Disposition and Condition chips too.
  addNode(store, 'threatactor', 300, 0);
  store.doc.nodes[0].status = 'tested';
  store.doc.nodes[0].flags = ['thermal'];
  store.selection.add(id);
  const { props, render } = panelDocument(t, store);
  render();
  const html = props.innerHTML;
  assert.match(html, /data-status="tested" aria-pressed="true"/);
  assert.match(html, /data-status="planned" aria-pressed="false"/);
  assert.match(html, /data-flag="thermal" aria-pressed="true"/);
  assert.match(html, /data-flag="bug" aria-pressed="false"/);
  assert.match(html, /data-disp="[^"]+" aria-pressed="false"/);
  assert.match(html, /data-cond="[^"]+" aria-pressed="false"/);
  const chips = html.match(/<button class="chip[^>]*>/g);
  for (const chip of chips) assert.match(chip, /aria-pressed="(true|false)"/, chip);
});

test('the node panel leaves out fields that mean nothing for the part, unless they hold a value', t => {
  const store = new Store();
  const bat = addNode(store, 'battery', 0, 0), temp = addNode(store, 'temp', 200, 0), plc = addNode(store, 'ot', 400, 0);
  const show = (id) => { store.selection.clear(); store.selection.add(id); const { props, render } = panelDocument(t, store); render(); return props.innerHTML; };
  const battery = show(bat);
  assert.doesNotMatch(battery, /data-prop="addr"/, 'a battery has no bus address');
  assert.doesNotMatch(battery, /data-disp=/, 'no disposition on a plain hardware board');
  assert.doesNotMatch(battery, /data-cond=/, 'no condition on a plain hardware board');
  assert.match(battery, /placeholder="e\.g\. TPS7A02"/, 'a power part suggests a power part number');
  assert.match(show(temp), /data-prop="addr"/, 'an I2C sensor keeps its address');
  assert.match(show(plc), /placeholder="e\.g\. Siemens S7-1200"/, 'a PLC suggests a PLC, not a microcontroller');
  assert.match(show(plc), /data-disp=/, 'IT and OT parts keep their security chips');
  store.doc.nodes.find((n) => n.id === bat).addr = '0x0B';
  store.doc.nodes.find((n) => n.id === bat).condition = 'issue';
  const filled = show(bat);
  assert.match(filled, /data-prop="addr"/, 'a filled-in address is never hidden');
  assert.match(filled, /data-cond="issue" aria-pressed="true"/, 'a set condition is never hidden');
});

test('wire and swimlane chips carry aria-pressed too', t => {
  const store = new Store(), a = addNode(store, 'mcu', 0, 0), b = addNode(store, 'imu', 300, 0);
  const wire = addWire(store, 'i2c', { node: a, port: 'i2c' }, { node: b, port: 'i2c' });
  store.doc.zones.push({ id: 'lane', kind: 'swimlane', label: 'Work', lanes: ['Lane 1'], orient: 'v' });
  store.setSelection([wire]);
  const { props, render } = panelDocument(t, store);
  render();
  assert.match(props.innerHTML, /data-warrow="" aria-pressed="true"/);
  assert.match(props.innerHTML, /data-wstyle="dashed" aria-pressed="false"/);
  assert.match(props.innerHTML, /data-wflow="" aria-pressed="true"/);
  store.setSelection(['lane']);
  render();
  assert.match(props.innerHTML, /data-orient="v" aria-pressed="true"/);
  assert.match(props.innerHTML, /data-orient="h" aria-pressed="false"/);
});

test('a swatch is named by its colour, not its hex code, and says when it is chosen', t => {
  // Panels from earlier tests still listen for language changes and render
  // into whatever document exists, so the fake document comes first and the
  // language is put back while it is still there.
  initI18n({ storage: null });
  t.after(() => setLang('en'));
  const store = new Store(), id = addNode(store, 'mcu', 0, 0);
  store.selection.add(id);
  const { props, render } = panelDocument(t, store);
  assert.equal(swatchName('#f87171'), 'Red');
  assert.equal(swatchName('#123456'), '#123456', 'an unlisted colour keeps its code');
  for (const c of ACCENT_SWATCHES) assert.notEqual(swatchName(c), c, c);
  const on = swatchButton('#38bdf8', true);
  assert.match(on, /aria-label="Sky blue"/);
  assert.match(on, /title="Sky blue"/);
  assert.match(on, /aria-pressed="true"/);
  assert.match(on, /class="swatch active"/);
  assert.match(swatchButton('#38bdf8', false), /aria-pressed="false"/);
  setLang('zh');
  assert.equal(swatchName('#f87171'), '红色');
  setLang('en');
  render();
  assert.match(props.innerHTML, /data-swatch="" title="[^"]+" aria-pressed="true"/, 'Auto is the chosen swatch of an uncoloured card');
});

test('a selection change commits the focused field before the panel is rebuilt', t => {
  const store = new Store(), a = addNode(store, 'mcu', 0, 0), b = addNode(store, 'imu', 300, 0);
  store.setSelection([a]);
  const { props, doc, render } = panelDocument(t, store);
  const label = textControl(doc, 'label', store.doc.nodes[0].label);
  props.controls.set('[data-prop]', [label]);
  render();
  assert.equal(props.paints.length, 1);
  label.focus();
  label.value = 'Typed, never blurred';
  // The click on the other card changes the selection while the field still
  // has focus; replacing the markup fires no change event by itself.
  store.setSelection([b]);
  props.controls.set('[data-prop]', []);
  render();
  assert.equal(store.doc.nodes[0].label, 'Typed, never blurred', 'the typed label reached the document');
  assert.equal(doc.activeElement, null, 'the field was blurred while still attached');
  assert.equal(props.paints.length, 2, 'the panel now shows the new selection');
  assert.match(props.innerHTML, /IMU|imu/i);
});

test('a store change while a field has focus refreshes the other controls and keeps the typed text', t => {
  const store = new Store(), id = addNode(store, 'aisbc', 0, 0);
  store.setSelection([id]);
  const { props, doc, render } = panelDocument(t, store);
  const part = textControl(doc, 'sublabel', '');
  props.controls.set('[data-prop]', [part]);
  props.controls.set('[data-prop="sublabel"]', [part]);
  render();
  assert.equal(props.paints.length, 1);
  assert.match(props.innerHTML, /data-prop="rail" placeholder="[^"]*" value=""/);
  // Enter in the part number field: the change commits with focus still on
  // the field, and the preset fills the rail. Then the store notifies.
  part.focus();
  part.value = 'Raspberry Pi 5';
  part.listeners.change();
  assert.equal(store.doc.nodes[0].rail, '5V');
  render();
  assert.equal(props.paints.length, 2, 'the panel was rebuilt even though a field had focus');
  assert.match(props.innerHTML, /data-prop="rail" placeholder="[^"]*" value="5V"/, 'the rail the preset filled is visible');
  assert.equal(part.value, 'Raspberry Pi 5');
  assert.equal(doc.activeElement, part, 'focus stays on the field');
  // Typing continues; an unrelated store change must not wipe the draft.
  part.value = 'Raspberry Pi 5 (8 GB)';
  store.apply(d => { d.nodes[0].notes = 'edited elsewhere'; });
  render();
  assert.equal(props.paints.length, 3);
  assert.equal(part.value, 'Raspberry Pi 5 (8 GB)');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, newDoc } from '../src/state.js';
import { addStep } from '../src/journey.js';
import { initJourney } from '../src/ui/journey-ui.js';
import { initI18n, setLang } from '../src/i18n.js';
import { MAX_SHARE_BYTES } from '../src/share.js';

function setup(t, { reducedMotion = true } = {}) {
  // Reset the shared locale while the DOM used by its listeners still exists.
  t.after(() => setLang('en'));
  const elements = new Map(), frames = new Map(), overlays = [], copied = [];
  const replace = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  };
  const element = () => ({ hidden: true, open: false, offsetHeight: 20, value: '4000',
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(event, fn) { this[event] = fn; },
    setAttribute() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => [],
    focus() {}, select() {}, scrollIntoView() {}, contains: () => false,
    showModal() { if (this.open) throw new Error('Dialog already open'); this.open = true; this.shown = (this.shown || 0) + 1; },
    close() { this.open = false; },
  });
  const get = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  replace('document', { getElementById: get, createElement: element, addEventListener() {}, querySelector: () => null });
  replace('window', { matchMedia: () => ({ matches: reducedMotion }), addEventListener() {}, removeEventListener() {} });
  replace('location', { origin: 'https://example.test', pathname: '/' });
  replace('navigator', { clipboard: { writeText: async value => copied.push(value) } });
  replace('CompressionStream', undefined);
  let frameId = 0;
  replace('requestAnimationFrame', fn => { frames.set(++frameId, fn); return frameId; });
  replace('cancelAnimationFrame', id => frames.delete(id));
  t.mock.method(globalThis, 'setTimeout', () => 1);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  initI18n({ storage: null }); setLang('en');
  const store = new Store(newDoc('Whole board'));
  const step = addStep(store, { cx: 100, cy: 100, zoom: 2 });
  const tools = { view: { x: 0, y: 0, zoom: 1 }, ui: {} };
  const api = initJourney({ svg: { getBoundingClientRect: () => ({ width: 800, height: 600 }), addEventListener() {} },
    store, tools, render() {}, recorder: { setOverlay: (...args) => overlays.push(args) }, propsPanel: { render() {} } });
  api.openMoment(new URLSearchParams({ step, present: '1' }));
  return { store, tools, get, frames, overlays, copied, api };
}

test('changing language keeps the all-board presentation instead of returning to a chapter', t => {
  const h = setup(t);
  h.get('present-all').click();
  setLang('zh');
  assert.equal(h.get('present-title').textContent, 'Whole board');
  assert.equal(h.get('present-copy').disabled, true);
  assert.deepEqual(h.overlays.at(-1), ['', '']);
});

test('replacing the board outside presentation cancels a pending journey camera tween', t => {
  const h = setup(t, { reducedMotion: false });
  h.get('present-exit').click();
  // A Go button uses the same camera path; expose the real panel's generated controls.
  h.get('journey-panel').hidden = false;
  const go = { dataset: { jact: 'go' }, closest: () => ({ dataset: { step: h.store.doc.journey[0].id } }),
    addEventListener(event, fn) { this[event] = fn; } };
  h.get('journey-panel').querySelectorAll = selector => selector === '[data-jact]' ? [go] : [];
  h.store.setSelection([]);
  go.click({});
  assert.ok(h.frames.size > 0);
  h.store.replaceDoc(newDoc('Replacement'));
  assert.equal(h.frames.size, 0);
});

for (const transition of ['exit', 'replace', 'all']) {
  test(`a pending moment share does not open a dialog after ${transition}`, async t => {
    const h = setup(t);
    const pending = h.get('present-copy').click();
    if (transition === 'exit') h.get('present-exit').click();
    else if (transition === 'replace') h.store.replaceDoc(newDoc('Replacement'));
    else h.get('present-all').click();
    await pending;
    assert.equal(h.get('story-link-dialog').open, false);
    assert.deepEqual(h.copied, []);
  });
}

test('overlapping moment shares open one modal without an unhandled rejection', async t => {
  const h = setup(t);
  await Promise.all([h.get('present-copy').click(), h.get('present-copy').click()]);
  assert.equal(h.get('story-link-dialog').shown, 1);
  assert.equal(h.copied.length, 1);
});

test('moment share encoding failures produce feedback rather than rejecting the click', async t => {
  const h = setup(t);
  h.store.doc.notes.push({ id: 'large', text: 'x'.repeat(MAX_SHARE_BYTES) });
  await assert.doesNotReject(h.get('present-copy').click());
  assert.equal(h.get('toast').textContent, 'This share link is too large to open.');
  assert.equal(h.get('story-link-dialog').open, false);
});

test('show-all frames wrapped zone captions above the zone top edge', async t => {
  const { zoneRect } = await import('../src/geometry.js');
  const h = setup(t);
  h.store.doc.zones = [{ id: 'z', x: 0, y: 0, w: 300, h: 120, label: 'A caption long enough to wrap onto several lines above the zone', color: '#4a90d9' }];
  h.get('present-all').click();
  const rect = zoneRect(h.store.doc.zones[0]);
  assert.ok(rect.y < 0, 'the wrapped caption rises above the zone rectangle');
  const zoom = Math.max(0.2, Math.min(1.5, (800 - 120) / rect.w, (600 - 44 - 160) / rect.h));
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  assert.equal(h.tools.view.zoom, zoom);
  assert.ok(Math.abs(h.tools.view.x - (800 / 2 - cx * zoom)) < 0.5, 'the camera centres on the zone visual extent');
  assert.ok(Math.abs(h.tools.view.y - ((600 - 44) / 2 - cy * zoom)) < 0.5, 'the camera rises to include the caption');
});

test('a selection change while a step field is focused commits the field and refreshes the selection buttons', t => {
  const h = setup(t);
  h.get('present-exit').click();
  const panel = h.get('journey-panel');
  panel.hidden = false;
  h.store.doc.nodes.push({ id: 'mcu1', kind: 'mcu', label: 'MCU', x: 0, y: 0 });
  h.store.setSelection([]);
  assert.match(panel.innerHTML, /data-jact="stops" disabled/);
  // A caption textarea keeps focus while the user clicks a card: the browser
  // moves focus only after the selection has already been announced.
  const caption = { tagName: 'TEXTAREA', attributes: [{ name: 'data-jfield', value: 'caption' }], parentElement: null,
    selectionStart: 2, selectionEnd: 2, blurred: 0, focused: 0, setSelectionRange() {},
    blur() { this.blurred++; globalThis.document.activeElement = null; },
    focus() { this.focused++; globalThis.document.activeElement = this; } };
  panel.contains = el => el === caption;
  panel.querySelector = selector => selector === '[data-jfield="caption"]' ? caption : null;
  globalThis.document.activeElement = caption;
  const before = panel.innerHTML;
  h.store.apply(doc => { doc.notes.push({ id: 'n1', text: 'Aside', x: 0, y: 0 }); });
  assert.equal(panel.innerHTML, before, 'a document change with the same selection leaves the field being edited alone');
  assert.equal(caption.blurred, 0);
  h.store.setSelection(['mcu1']);
  assert.equal(caption.blurred, 1, 'the pending field change commits before the rebuild');
  assert.doesNotMatch(panel.innerHTML, /data-jact="stops" disabled/);
  assert.match(panel.innerHTML, /data-jact="stops" title="[^"]+">/, 'enabled, with its tooltip');
  assert.equal(caption.focused, 1, 'focus returns to the same field after the rebuild');
});

// The Present menu's "Present story" row takes the same path as the panel's
// Present button: from the first chapter, with the overlay up.
test('present() starts the story from its first chapter, as the panel button does', t => {
  const h = setup(t);
  h.get('present-exit').click();
  assert.equal(h.get('present-overlay').hidden, true);
  h.api.present();
  assert.equal(h.get('present-overlay').hidden, false);
  assert.equal(h.tools.ui.presenting, true);
});

test('the story steps panel is headed Story and can be closed from its own header', t => {
  const h = setup(t);
  const panel = h.get('journey-panel');
  panel.hidden = false;
  h.store.apply(doc => { doc.journey[0].label = 'Again'; });
  assert.match(panel.innerHTML, /<h3>Story<button class="panel-toggle"/);
  assert.doesNotMatch(panel.innerHTML, /Journey/);
  assert.match(panel.innerHTML, /<button id="journey-close" class="panel-toggle" type="button" aria-label="Close story steps" title="Close story steps">&times;<\/button><\/h3>/);
});

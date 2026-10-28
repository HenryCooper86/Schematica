// Keyboard and screen-reader behaviour of the panels and menus, in the same
// minimal fake-document style as ui-panels.test.js: each test installs only
// the globals the module under test touches and removes them afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayKeyIgnored } from '../src/ui/replay-ui.js';
import { initExamplesMenu } from '../src/ui/examples-menu.js';
import { initLayoutToggles } from '../src/ui/panels.js';
import { initJourney } from '../src/ui/journey-ui.js';
import { Store, newDoc } from '../src/state.js';
import { addStep } from '../src/journey.js';
import { initI18n, setLang } from '../src/i18n.js';

const SRC = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function install(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]));
}

// ---- Replay shortcuts ----
const target = (tag, inside = {}) => ({
  closest: (selector) => selector.split(',').map((s) => s.trim()).some((s) => s === tag || inside[s]) ? {} : null,
});

test('replay shortcuts stay out of fields and leave Space to a focused button', () => {
  assert.equal(replayKeyIgnored({ key: ' ', target: target('button') }), true, 'Space activates the button itself');
  assert.equal(replayKeyIgnored({ key: 'ArrowRight', target: target('button') }), false, 'arrows still step from the Play button');
  assert.equal(replayKeyIgnored({ key: 'ArrowLeft', target: target('input') }), true, 'the range scrubber keeps its arrows');
  assert.equal(replayKeyIgnored({ key: ' ', target: target('input') }), true);
  assert.equal(replayKeyIgnored({ key: 'ArrowRight', target: target('select') }), true);
  assert.equal(replayKeyIgnored({ key: ' ', target: target('textarea') }), true);
  assert.equal(replayKeyIgnored({ key: ' ', target: target('span', { '[contenteditable]': true }) }), true);
  assert.equal(replayKeyIgnored({ key: 'Escape', target: target('input') }), false, 'Escape is global');
  assert.equal(replayKeyIgnored({ key: 'Escape', target: target('button') }), false);
  assert.equal(replayKeyIgnored({ key: ' ', target: target('div') }), false, 'the dock itself answers Space');
  assert.equal(replayKeyIgnored({ key: ' ', target: {} }), false, 'a target without closest (the window) is not a field');
});

test('the replay stream is not a live region; one status line announces the newest action', () => {
  const src = SRC('src/ui/replay-ui.js');
  assert.ok(!/<ol data-r="stream"[^>]*aria-live/.test(src), 'the rebuilt list is silent');
  assert.match(src, /data-r="announce" role="status" aria-live="polite"/);
  assert.match(src, /q\('announce'\)\.setAttribute\('aria-busy', String\(playing\)\)/);
  assert.ok(!src.includes('.toLocaleString()'), 'counters go through fmtNumber');
});

// ---- Examples menu ----
function examplesFixture(t) {
  const btn = {
    attrs: {}, listeners: {}, focused: 0,
    addEventListener(event, fn) { this.listeners[event] = fn; },
    setAttribute(name, value) { this.attrs[name] = value; },
    focus() { this.focused += 1; doc.activeElement = this; },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 80, bottom: 24 }),
    contains: () => false,
  };
  const item = { dataset: { guide: '1' }, listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } };
  const menu = {
    hidden: true, innerHTML: '', style: {},
    querySelectorAll: () => [item],
    getBoundingClientRect: () => ({ width: 200, height: 120 }),
    contains: (el) => el === item,
  };
  const win = { innerWidth: 1200, innerHeight: 800, listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; }, removeEventListener() {} };
  const doc = { activeElement: null, events: [], getElementById: (id) => (id === 'examples-menu' ? menu : btn), dispatchEvent(e) { this.events.push(e.type); } };
  install(t, 'window', win);
  install(t, 'document', doc);
  initI18n({ storage: null });
  initExamplesMenu({ store: new Store() });
  return { btn, item, menu, win, doc };
}

test('the Examples button reports the open menu and takes focus back when Escape closes it', async (t) => {
  const { btn, item, menu, win, doc } = examplesFixture(t);
  btn.listeners.click();
  await tick(); // the outside-click dismisser is armed a tick after opening
  assert.equal(menu.hidden, false);
  assert.equal(btn.attrs['aria-expanded'], 'true');
  doc.activeElement = item;
  win.listeners.keydown({ key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(btn.attrs['aria-expanded'], 'false');
  assert.equal(btn.focused, 1, 'focus went back to the button before the item was destroyed');
  assert.equal(menu.innerHTML, '');
});

test('activating an item returns focus to the button; closing with focus elsewhere leaves it alone', async (t) => {
  const { btn, item, menu, win, doc } = examplesFixture(t);
  btn.listeners.click();
  await tick();
  doc.activeElement = item;
  item.listeners.click();
  assert.equal(menu.hidden, true);
  assert.equal(btn.focused, 1);
  assert.deepEqual(doc.events, ['schematica:open-guide']);
  btn.listeners.click();
  await tick();
  doc.activeElement = null;
  win.listeners.keydown({ key: 'Escape' });
  assert.equal(btn.focused, 1, 'no focus steal when the user was not in the menu');
  assert.equal(btn.attrs['aria-expanded'], 'false');
});

// ---- Layout toggles ----
test('a held B or P key toggles its panel once, not on every repeat', (t) => {
  const classes = new Set();
  const app = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) } };
  const button = () => ({ title: '', listeners: {}, classList: { toggle() {} }, setAttribute() {}, addEventListener(event, fn) { this.listeners[event] = fn; } });
  const buttons = { 'btn-palette': button(), 'btn-panels': button(), 'btn-journey': button() };
  const win = { listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } };
  install(t, 'window', win);
  install(t, 'document', { getElementById: (id) => (id === 'app' ? app : buttons[id]), querySelector: () => null });
  initI18n({ storage: null });
  initLayoutToggles();
  const press = (key, repeat) => win.listeners.keydown({ key, repeat, target: null });
  press('b', false);
  assert.equal(classes.has('palette-hidden'), true);
  press('b', true);
  press('b', true);
  assert.equal(classes.has('palette-hidden'), true, 'auto-repeat does not flutter the palette');
  press('p', true);
  assert.equal(classes.has('panels-hidden'), false);
  press('p', false);
  assert.equal(classes.has('panels-hidden'), true);
});

// ---- Journey panel ----
function journeyFixture(t) {
  t.after(() => setLang('en'));
  const elements = new Map();
  const element = () => ({
    hidden: true, open: false, offsetHeight: 20, value: '4000', textContent: '', disabled: false,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(event, fn) { this[event] = fn; },
    setAttribute() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => [],
    focus() {}, select() {}, scrollIntoView() {}, contains: () => false, showModal() { this.open = true; }, close() { this.open = false; },
  });
  const get = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  install(t, 'document', { getElementById: get, createElement: element, addEventListener() {}, querySelector: () => null, activeElement: null });
  install(t, 'window', { matchMedia: () => ({ matches: true }), addEventListener() {}, removeEventListener() {} });
  install(t, 'requestAnimationFrame', () => 1);
  install(t, 'cancelAnimationFrame', () => {});
  t.mock.method(globalThis, 'setTimeout', () => 1);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  initI18n({ storage: null }); setLang('en');
  const store = new Store(newDoc('Board'));
  const step = addStep(store, { cx: 100, cy: 100, zoom: 2 });
  const api = initJourney({ svg: { getBoundingClientRect: () => ({ width: 800, height: 600 }), addEventListener() {} },
    store, tools: { view: { x: 0, y: 0, zoom: 1 }, ui: {} }, render() {}, recorder: { setOverlay() {} }, propsPanel: { render() {} } });
  return { store, step, get, api };
}

test('journey step and stop fields carry labels that name their step', (t) => {
  const { store, step, get } = journeyFixture(t);
  store.apply((doc) => { doc.journey[0].stops = [{ id: 's1', node: 'ghost', caption: 'Hi' }]; });
  addStep(store, { cx: 0, cy: 0, zoom: 1 });
  const panel = get('journey-panel');
  panel.hidden = false;
  store.apply((doc) => { doc.journey[1].label = 'Second'; });
  const html = panel.innerHTML;
  assert.match(html, /data-jfield="label" aria-label="Step 1 title"/);
  assert.match(html, /data-jfield="caption" aria-label="Step 1 caption"/);
  assert.match(html, /data-jfield="label" aria-label="Step 2 title"/);
  assert.match(html, /data-stop-caption aria-label="Stop 1 caption"/);
  setLang('zh');
  assert.match(panel.innerHTML, /aria-label="第 1 步标题"/);
  assert.ok(step);
});

test('a presented stop whose part is gone says so in one translated sentence', (t) => {
  const { store, step, get, api } = journeyFixture(t);
  store.apply((doc) => { doc.journey[0].stops = [{ id: 's1', node: 'ghost', caption: 'Hi' }]; });
  api.openMoment(new URLSearchParams({ step, stop: 's1', present: '1' }));
  assert.equal(get('present-caption').textContent, 'Missing part: ghost. Hi');
  setLang('zh');
  assert.equal(get('present-caption').textContent, '部件已缺失：ghost。Hi');
});

// ---- Palette ----
test('palette headings fold through a button that reports aria-expanded, and a library tile nests no controls', () => {
  const src = SRC('src/ui/palette-ui.js');
  assert.match(src, /<h3 class="my-parts-head"><button type="button" class="cat-toggle" aria-expanded="true">/);
  assert.match(src, /btn\.className = 'cat-toggle'/);
  assert.match(src, /btn\.setAttribute\('aria-expanded', String\(!group\.collapsed\)\)/);
  assert.match(src, /myToggle\.setAttribute\('aria-expanded', String\(!myCollapsed\)\)/);
  assert.ok(!src.includes("h.addEventListener('click'"), 'the heading itself is no longer the click target');
  assert.ok(!src.includes("el.setAttribute('role', 'button')"), 'the tile is no longer a div acting as a button');
  assert.match(src, /<button type="button" class="pi-place" draggable="true">/);
  assert.match(src, /<\/span><\/button>`\n\s*\+ `<span class="pi-tools">/, 'the tools follow the place button as a sibling');
  assert.match(src, /el\.dataset\.template = t\.id/, 'the wrapper keeps the template id the search and tests read');
  assert.match(src, /const COLLAPSED_KEY = 'schematica\.palette\.collapsed'/);
  assert.match(src, /const RECENT_KEY = 'schematica\.palette\.recent'/);
});

test('the stylesheet carries the per-theme strong accent and link tokens and no stray pale blue text', () => {
  const css = SRC('css/style.css');
  assert.ok(!/color: #7dd3fc/.test(css), 'active text uses var(--accent-strong)');
  assert.match(css, /--accent-strong: #7dd3fc;/);
  assert.match(css, /html\[data-theme="light"\] \{[^}]*--accent-strong: #0369a1;[^}]*--link: #0369a1;/);
  assert.match(css, /\.ai-note a \{ color: var\(--link\)/);
  assert.match(css, /#app \{\n  height: 100vh;\n  height: 100dvh;/);
  assert.match(css, /#legend \{\n  position: absolute;\n  z-index: 22;/);
  assert.match(css, /@media \(max-width: 900px\)/);
});

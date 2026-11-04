// The toolbar's Present menu: one place for every way of showing a board
// (present the story, edit its steps, replay an incident, record a video,
// export an animation). The rows are the shipped buttons, moved into the
// menu; while a recording runs the Present button carries the live timer and
// the menu leads with "Stop recording". A small fake DOM, in the style of
// ui-a11y.test.js: only what the module touches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initPresentMenu } from '../src/ui/toolbar-more.js';
import { initI18n, setLang } from '../src/i18n.js';
import { Store, newDoc } from '../src/state.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function install(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]));
}

function fakeDom(t) {
  const byId = new Map();
  const doc = { activeElement: null, getElementById: (id) => byId.get(id) || null };
  class El {
    constructor(id, tag = 'BUTTON') {
      Object.assign(this, { id, tagName: tag, attrs: {}, listeners: {}, classes: new Set(), hidden: false, disabled: false, parentElement: null, children: [], textContent: '', title: '' });
      if (id) byId.set(id, this);
    }
    get classList() {
      const c = this.classes;
      return { add: (n) => c.add(n), remove: (n) => c.delete(n), contains: (n) => c.has(n), toggle: (n, on = !c.has(n)) => (on ? c.add(n) : c.delete(n)) };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
    fire(type, extra = {}) {
      const event = { type, target: this, detail: 1, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
      for (let el = this; el; el = el.parentElement) for (const fn of el.listeners[type] || []) fn({ ...event, currentTarget: el });
      return event;
    }
    click(detail = 1) { if (!this.disabled) this.fire('click', { detail }); }
    key(key) { return this.fire('keydown', { key }); }
    focus() { doc.activeElement = this; }
    closest(sel) { for (let el = this; el; el = el.parentElement) if (sel === 'button' && el.tagName === 'BUTTON') return el; return null; }
    contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
    append(...els) { for (const el of els) { el.remove(); el.parentElement = this; this.children.push(el); } }
    prepend(el) { el.remove(); el.parentElement = this; this.children.unshift(el); }
    before(el) { const p = this.parentElement; el.remove(); el.parentElement = p; p.children.splice(p.children.indexOf(this), 0, el); }
    after(el) { const p = this.parentElement; el.remove(); el.parentElement = p; p.children.splice(p.children.indexOf(this) + 1, 0, el); }
    remove() { const p = this.parentElement; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; }
    get nextElementSibling() { const p = this.parentElement; return p ? p.children[p.children.indexOf(this) + 1] || null : null; }
    get previousElementSibling() { const p = this.parentElement; return p ? p.children[p.children.indexOf(this) - 1] || null : null; }
    querySelectorAll(sel) {
      const all = [];
      const walk = (el) => { for (const c of el.children) { all.push(c); walk(c); } };
      walk(this);
      if (sel === 'button:not([hidden])') return all.filter((el) => el.tagName === 'BUTTON' && !el.hidden);
      return all.filter((el) => el.tagName === sel.toUpperCase());
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  const wrap = new El('', 'DIV');
  const button = new El('btn-present');
  const timer = new El('present-timer', 'SPAN');
  button.append(timer);
  const menu = new El('present-menu', 'DIV');
  menu.hidden = true;
  const rows = ['present-story', 'btn-journey', 'present-replay', 'sep', 'btn-rec', 'btn-export'].map((id) => (id === 'sep' ? new El('', 'DIV') : new El(id)));
  menu.append(...rows);
  wrap.append(button, menu);
  const exportBtn = rows.at(-1);
  const loopGif = new El('export-gifloop-go');
  const win = { listeners: {}, addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }, removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); } };
  install(t, 'document', doc);
  install(t, 'window', win);
  return { doc, win, button, timer, menu, exportBtn, loopGif, get: (id) => byId.get(id), ids: () => menu.children.map((el) => el.id || '—') };
}

function setup(t, { steps = 0, incident = false } = {}) {
  t.after(() => setLang('en'));
  initI18n({ storage: null });
  setLang('en');
  const dom = fakeDom(t);
  const store = new Store(newDoc('Board'));
  store.apply((doc) => {
    doc.journey = Array.from({ length: steps }, (_, i) => ({ id: `s${i}`, label: `Step ${i + 1}`, caption: '', view: { cx: 0, cy: 0, zoom: 1 } }));
    if (incident) doc.incident = { title: 'IR-1', phases: [{ name: 'recon' }], events: [{ ts: 1, last: 1, phase: 'recon', actor: 'x', target: 'a', action: 'scan', count: 1, nodes: [], wires: [] }] };
  });
  const calls = { present: 0, replay: 0, toasts: [], journeyClicks: 0, exportClicks: 0 };
  dom.get('btn-journey').addEventListener('click', () => { calls.journeyClicks++; });
  dom.exportBtn.addEventListener('click', () => { calls.exportClicks++; });
  const menu = initPresentMenu({
    store,
    story: { present: () => { calls.present++; } },
    replay: { enter: () => { calls.replay++; } },
    toast: (msg) => calls.toasts.push(msg),
  });
  return { ...dom, store, calls, api: menu };
}

test('the Present button names itself and every row reads its label in the interface language', (t) => {
  const { button, get } = setup(t);
  assert.equal(button.title, 'Present and export');
  assert.equal(button.getAttribute('aria-label'), 'Present and export');
  const labels = () => ['present-story', 'btn-journey', 'present-replay', 'btn-rec', 'btn-export'].map((id) => get(id).getAttribute('data-menu-label'));
  assert.deepEqual(labels(), ['Present story', 'Edit story steps', 'Replay incident', 'Record video', 'Export…']);
  setLang('zh');
  assert.deepEqual(labels(), ['演示导览', '编辑导览步骤', '回放事件', '录制视频', '导出…']);
  assert.equal(button.getAttribute('aria-label'), '演示与导出');
});

test('the menu opens and closes like More: arrow keys, Escape and an outside press', async (t) => {
  const { button, menu, doc, win, get } = setup(t, { steps: 1 });
  button.key('ArrowDown');
  assert.equal(menu.hidden, false);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, get('present-story'), 'ArrowDown lands on the first row');
  get('present-story').key('ArrowDown');
  assert.equal(doc.activeElement, get('btn-journey'));
  get('btn-journey').key('ArrowDown');
  assert.equal(doc.activeElement, get('btn-rec'), 'the hidden Replay row is skipped');
  get('btn-rec').key('Escape');
  assert.equal(menu.hidden, true);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, button, 'Escape hands focus back to Present');
  button.click();
  assert.equal(menu.hidden, false);
  for (const fn of win.listeners.pointerdown) fn({ target: {} });
  assert.equal(menu.hidden, true, 'a press outside closes it');
  await tick();
});

test('Replay incident is offered only on a board rebuilt from a log', (t) => {
  const plain = setup(t);
  plain.button.click();
  assert.equal(plain.get('present-replay').hidden, true);
  const incident = setup(t, { incident: true });
  incident.button.click();
  assert.equal(incident.get('present-replay').hidden, false);
  incident.get('present-replay').click();
  assert.equal(incident.calls.replay, 1);
});

test('Present story starts the story; with no steps yet it opens the steps instead and says why', (t) => {
  const withSteps = setup(t, { steps: 2 });
  withSteps.get('present-story').click();
  assert.equal(withSteps.calls.present, 1);
  assert.equal(withSteps.calls.journeyClicks, 0);
  const empty = setup(t);
  empty.get('present-story').click();
  assert.equal(empty.calls.present, 0);
  assert.equal(empty.calls.journeyClicks, 1, 'the story steps panel opens');
  assert.match(empty.calls.toasts[0], /story step/);
  empty.get('btn-journey').setAttribute('aria-expanded', 'true');
  empty.get('present-story').click();
  assert.equal(empty.calls.journeyClicks, 1, 'an open panel is not toggled shut');
});

test('while recording, Present shows the live timer and the menu leads with Stop recording', (t) => {
  const { api, button, timer, get, ids, menu, doc } = setup(t);
  assert.deepEqual(ids(), ['present-story', 'btn-journey', 'present-replay', '—', 'btn-rec', 'btn-export']);
  api.recording({ recording: true, encoding: false, starting: false, elapsed: 75, clock: '1:15' });
  assert.ok(button.classList.contains('recording'));
  assert.equal(timer.textContent, '1:15');
  assert.match(button.title, /1:15/);
  assert.equal(get('btn-rec').getAttribute('data-menu-label'), 'Stop recording (1:15)');
  assert.equal(get('btn-rec').getAttribute('aria-label'), 'Stop recording (1:15)');
  assert.equal(ids()[0], 'btn-rec', 'Stop recording is the first row');
  button.key('ArrowDown');
  assert.equal(doc.activeElement, get('btn-rec'));
  assert.equal(menu.hidden, false);
  api.recording({ recording: false, encoding: true, starting: false, elapsed: 0, clock: '0:00' });
  assert.ok(!button.classList.contains('recording'));
  assert.equal(timer.textContent, 'Encoding…');
  api.recording({ recording: false, encoding: false, starting: false, elapsed: 0, clock: '0:00' });
  assert.equal(timer.textContent, '');
  assert.equal(button.title, 'Present and export');
  assert.equal(get('btn-rec').getAttribute('data-menu-label'), 'Record video');
  assert.deepEqual(ids(), ['present-story', 'btn-journey', 'present-replay', '—', 'btn-rec', 'btn-export'], 'Record video goes back to its place');
});

test('Export is a row of the Present menu, after Record video', (t) => {
  const { ids } = setup(t);
  assert.deepEqual(ids().slice(-2), ['btn-rec', 'btn-export']);
  assert.ok(!ids().includes('present-export'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { initEmptyState } from '../src/ui/empty-state.js';
import { Store, newDoc } from '../src/state.js';
import { setBoardMode } from '../src/board-mode.js';
import { initI18n } from '../src/i18n.js';

// Just enough DOM for the start card: innerHTML is kept as a string, and the
// buttons it names come back as objects whose onclick the card sets.
function fakeDom(t) {
  const card = {
    hidden: false, buttons: new Map(), attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    set innerHTML(html) {
      this.html = html;
      this.buttons = new Map([...html.matchAll(/data-start(-mode)?="([a-z]+)"/g)].map((m) => [`${m[1] ? 'mode' : 'start'}:${m[2]}`, { setAttribute() {}, onclick: null, dataset: { startMode: m[2] } }]));
    },
    get innerHTML() { return this.html; },
    querySelector(sel) { const m = /data-start=([a-z]+)/.exec(sel); return this.buttons.get(`start:${m[1]}`) || null; },
    querySelectorAll(sel) { return [...this.buttons].filter(([k]) => k.startsWith(sel.includes('mode') ? 'mode:' : 'start:')).map(([, b]) => b); },
    starts() { return [...this.html.matchAll(/data-start="([a-z]+)"/g)].map((m) => m[1]); },
  };
  const wrap = { append() {} };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById: (id) => (id === 'canvas-wrap' ? wrap : null),
    createElement: () => card,
    dispatchEvent() {},
  } });
  t.after(() => (previous ? Object.defineProperty(globalThis, 'document', previous) : delete globalThis.document));
  return card;
}

test('the start card says what the product is for and offers the incident-log rebuild', (t) => {
  initI18n({ storage: null });
  const card = fakeDom(t);
  const started = [];
  initEmptyState({ store: new Store(newDoc('Empty')), importer: { start: (mode) => started.push(mode) } });
  assert.match(card.innerHTML, /empty-lead[^>]*>Draw, review and share architecture/);
  assert.ok(card.innerHTML.indexOf('empty-lead') < card.innerHTML.indexOf('What are you drawing?'), 'the purpose line comes first');
  assert.deepEqual(card.starts(), ['guide', 'examples', 'assistant', 'cve', 'log']);
  assert.match(card.innerHTML, /Guided walkthrough \(hardware, UART\)/);
  assert.match(card.innerHTML, /Rebuild an incident from a log \(no API key\)/);
  card.querySelector('[data-start=log]').onclick();
  card.querySelector('[data-start=cve]').onclick();
  assert.deepEqual(started, ['log', 'cve']);
});

test('a security board lists its two key-free builds first', (t) => {
  initI18n({ storage: null });
  const card = fakeDom(t);
  const store = new Store(newDoc('Empty'));
  initEmptyState({ store, importer: { start() {} } });
  setBoardMode(store, 'security');
  assert.deepEqual(card.starts(), ['cve', 'log', 'examples', 'assistant', 'guide']);
  setBoardMode(store, 'network');
  assert.deepEqual(card.starts(), ['guide', 'examples', 'assistant', 'cve', 'log']);
});

test('without an importer the card offers no build it cannot run', (t) => {
  initI18n({ storage: null });
  const card = fakeDom(t);
  initEmptyState({ store: new Store(newDoc('Empty')) });
  assert.deepEqual(card.starts(), ['guide', 'examples', 'assistant']);
});

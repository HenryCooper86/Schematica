import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, newDoc } from '../src/state.js';
import { initDialogs } from '../src/ui/dialogs.js';
import { setThemePreference } from '../src/theme.js';
import { initI18n, setLang } from '../src/i18n.js';

function setup(t, { confirmClear = true, rootDoc = null } = {}) {
  const elements = new Map(), downloads = [], images = [], blobs = [], events = [];
  const replace = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  };
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', checked: false, files: [], dataset: {}, classList: { add() {}, remove() {} },
      addEventListener(event, fn) { this[event] = fn; }, close() {}, append() {}, setAttribute() {},
      showModal() { this.open = true; }, querySelector: () => null, querySelectorAll: () => [],
    });
    return elements.get(id);
  };
  const context = { drawImage() {}, fillRect() {}, scale() {} };
  replace('confirm', () => confirmClear);
  replace('document', {
    getElementById: get, dispatchEvent: event => events.push(event),
    querySelectorAll: selector => selector === '[data-check-mode]' ? ['design', 'readiness', 'layout', 'power'].map(mode => {
      const button = get(`mode-${mode}`); button.dataset.checkMode = mode; return button;
    }) : [],
    createElement: tag => tag === 'canvas' ? { getContext: () => context, toBlob: fn => fn(new Blob(['pixels'])) }
      : { click() { downloads.push(this.download); }, dataset: {}, setAttribute() {}, append() {} },
  });
  replace('Image', class {
    constructor() { images.push(this); this.width = 16; this.height = 16; }
  });
  t.mock.method(URL, 'createObjectURL', blob => { blobs.push(blob); return 'blob:export-test'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(globalThis, 'setTimeout', () => 1);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  initI18n({ storage: null }); setLang('en'); setThemePreference('dark');
  t.after(() => { setLang('en'); setThemePreference('system'); });
  const store = new Store(newDoc('Original board'));
  store.doc.nodes.push({ id: 'part', kind: 'mcu', label: 'Original part', x: 0, y: 0, locked: true });
  const dialogs = initDialogs({ store, getRootDoc: () => rootDoc || store.doc });
  get('export-w').value = '16'; get('export-h').value = '16'; get('export-theme').value = 'current';
  return { store, get, downloads, images, blobs, events, dialogs };
}

test('saving inside a subsystem names and serializes the root board', async t => {
  const h = setup(t, { rootDoc: newDoc('Whole project') });
  h.get('btn-save').click();
  assert.deepEqual(h.downloads, ['Whole_project.schematica.json']);
  assert.equal(JSON.parse(await h.blobs[0].text()).title, 'Whole project');
});

test('only completed design/readiness checks announce the checked document', t => {
  const h = setup(t);
  h.get('btn-check').click();
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].type, 'schematica:design-checked');
  assert.deepEqual(h.events[0].detail.doc, h.store.doc);
  for (const mode of ['layout', 'power']) {
    h.get(`mode-${mode}`).click();
    h.get('btn-check').click();
    assert.equal(h.events.length, 1, `${mode} is not a design check`);
  }
  h.get('mode-readiness').click();
  assert.equal(h.events.length, 2);
  h.get('mode-layout').click();
  h.dialogs.runChecks();
  assert.equal(h.events.length, 3, 'Review can explicitly run design checks regardless of the last dialog mode');
});

test('Clear board keeps the project name and honors cancellation and replacement guards', t => {
  const h = setup(t);
  const before = structuredClone(h.store.doc);
  const guard = () => false;
  h.store.beforeReplace.add(guard);
  h.get('btn-clear').click();
  assert.deepEqual(h.store.doc, before, 'unsaved drafts may veto clearing');
  h.store.beforeReplace.delete(guard);
  h.get('btn-clear').click();
  assert.deepEqual(h.store.doc, newDoc('Original board'));
  assert.equal(h.get('btn-new').click, undefined, 'file dialogs must not clear through New');
});

test('cancelling Clear board leaves every document field intact', t => {
  const h = setup(t, { confirmClear: false });
  const before = structuredClone(h.store.doc);
  h.get('btn-clear').click();
  assert.deepEqual(h.store.doc, before);
});

for (const [button, extension] of [['export-png-go', 'png'], ['export-pdf-go', 'pdf']]) {
  test(`${extension.toUpperCase()} filename belongs to the board rendered before asynchronous decoding`, async t => {
    const h = setup(t);
    h.get(button).click();
    h.store.replaceDoc(newDoc('Replacement board'));
    await h.images[0].onload();
    // PDF's JPEG conversion finishes in a microtask.
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.downloads, [`Original_board.${extension}`]);
  });
}

test('Share link copies nothing from an empty board and names no character count', async t => {
  const empty = setup(t, { rootDoc: newDoc('Empty') });
  const copied = [];
  for (const [key, value] of [['navigator', { clipboard: { writeText: async text => copied.push(text) } }], ['location', { origin: 'https://example.test', pathname: '/' }]]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  await empty.get('btn-share').click();
  assert.deepEqual(copied, []);
  assert.equal(empty.get('toast').textContent, 'Nothing to share yet: add a part first.');

  const full = setup(t);
  await full.get('btn-share').click();
  assert.equal(copied.length, 1);
  assert.match(copied[0], /^https:\/\/example\.test\/#[dj]=/);
  assert.equal(full.get('toast').textContent, 'Share link copied.');
});

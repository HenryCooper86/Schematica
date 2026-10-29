import test from 'node:test';
import assert from 'node:assert/strict';
import { initProjects } from '../src/ui/projects-ui.js';
import { createProjects } from '../src/projects.js';
import { createAutosave } from '../src/autosave.js';
import { saveFeedback } from '../src/save-feedback.js';
import { Store, newDoc } from '../src/state.js';

function setup(t, { onPurge = () => {} } = {}) {
  const values = new Map();
  let blocked = false, reloads = 0, purges = 0, hashClears = 0;
  const storage = { getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (blocked && key.startsWith('schematica.autosave')) throw new Error('quota'); values.set(key, value); },
    removeItem: key => values.delete(key) };
  const projects = createProjects(storage);
  const second = projects.create('Second');
  projects.switchTo('main');
  const store = new Store(newDoc('Original'));
  const autosave = createAutosave({ store, storage, schedule: () => 1, cancel() {} });
  t.after(() => { blocked = false; autosave.dispose(); });
  const buttons = new Map();
  const element = () => ({ style: {}, dataset: {}, hidden: true,
    classList: { add() {}, remove() {} },
    setAttribute() {}, addEventListener() {}, focus() {}, contains: () => false,
    getBoundingClientRect: () => ({ left: 0, bottom: 20, width: 200, height: 200 }),
    querySelector(selector) { if (!buttons.has(selector)) buttons.set(selector, element()); return buttons.get(selector); },
    querySelectorAll: () => [] });
  const menu = element(), button = element(), notice = element(), newButton = element();
  menu.listeners = {};
  menu.addEventListener = (type, fn) => { menu.listeners[type] = fn; };
  newButton.addEventListener = (event, handler) => { if (event === 'click') newButton.click = handler; };
  const switchButton = { ...element(), dataset: { project: second.id } };
  menu.querySelectorAll = () => [switchButton];
  const replace = (key, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  };
  replace('document', { body: { append() {} }, createElement: () => menu,
    getElementById: id => id === 'toast' ? notice : id === 'btn-new' ? newButton : button, addEventListener() {} });
  replace('window', { innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} });
  replace('history', { replaceState() { hashClears++; } });
  replace('location', { pathname: '/', search: '' });
  replace('confirm', () => true);
  t.mock.method(globalThis, 'setTimeout', () => 1);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  const ui = initProjects({ projects, store, navigation: { rootDoc: () => store.doc }, autosave,
    getSaveFeedback: () => saveFeedback({ autosave: 'saved', backup: projects.backupState(store.doc) }), save() {},
    revisions: { purge: async () => { purges++; onPurge(); } }, reload: () => { reloads++; } });
  return { projects, store, autosave, ui, notice, buttons, switchButton, values, newButton, menu, button,
    block: value => { blocked = value; },
    state: () => ({ reloads, purges, hashClears }) };
}

test('toolbar New preserves the current board and creates a separate project', t => {
  const h = setup(t);
  h.store.apply(doc => { doc.title = 'Keep this project'; });
  assert.equal(typeof h.newButton.click, 'function');
  h.block(true);
  h.newButton.click();
  assert.equal(h.projects.activeId(), 'main');
  assert.equal(h.state().reloads, 0);
  h.block(false);
  h.newButton.click();
  assert.notEqual(h.projects.activeId(), 'main');
  assert.equal(h.projects.list().length, 3);
  assert.equal(h.state().reloads, 1);
  assert.equal(JSON.parse(h.values.get('schematica.autosave')).title, 'Keep this project');
  assert.equal(h.store.doc.title, 'Keep this project', 'the old document is never cleared');
});

for (const action of ['new', 'switch', 'remove']) {
  test(`${action} project keeps the current board open when autosave fails`, async t => {
    const h = setup(t);
    h.store.apply(doc => { doc.title = 'Unsaved work'; });
    h.block(true);
    h.ui.open();
    const run = action === 'switch' ? h.switchButton : h.buttons.get(`[data-project-${action}]`);
    await run.onclick();
    assert.deepEqual(h.state(), { reloads: 0, purges: 0, hashClears: 0 });
    assert.equal(h.projects.activeId(), 'main');
    assert.equal(h.store.doc.title, 'Unsaved work');
    assert.match(h.notice.textContent, /[Ss]av/);
    h.block(false);
    h.ui.open();
    await run.onclick();
    assert.equal(h.state().reloads, 1, 'the same action works after storage recovers');
    if (action === 'remove') {
      h.autosave.flush(); // pagehide after the reload request
      assert.equal(h.values.has('schematica.autosave'), false, 'lifecycle flushing must not recreate the deleted board');
    }
  });
}

test('a document change while the removed project is being purged does not touch the surviving project', async t => {
  const h = setup(t, { onPurge: () => h.store.apply(doc => { doc.title = 'Still the doomed board'; }) });
  h.store.apply(doc => { doc.title = 'Doomed board'; });
  const survivorId = h.projects.list().find(p => !p.active).id;
  assert.equal(h.projects.active().title, 'Doomed board');
  h.ui.open();
  await h.buttons.get('[data-project-remove]').onclick();
  assert.equal(h.state().purges, 1);
  assert.equal(h.projects.activeId(), survivorId);
  assert.equal(h.projects.list().find(p => p.id === survivorId).title, 'Second', 'the deleted board never wrote its title onto the survivor');
});

test('arrow keys walk the projects menu; Escape and Tab are left alone', t => {
  const h = setup(t);
  const items = [0, 1, 2].map(() => ({ focused: 0, focus() { this.focused++; } }));
  h.menu.querySelectorAll = () => items;
  h.ui.open();
  assert.equal(typeof h.menu.listeners.keydown, 'function');
  const press = key => { const e = { key, prevented: false, preventDefault() { this.prevented = true; } }; h.menu.listeners.keydown(e); return e; };
  const focusedCounts = () => items.map(i => i.focused);
  globalThis.document.activeElement = items[0];
  assert.equal(press('ArrowDown').prevented, true);
  assert.deepEqual(focusedCounts(), [0, 1, 0]);
  globalThis.document.activeElement = items[0];
  press('ArrowUp');
  assert.deepEqual(focusedCounts(), [0, 1, 1], 'ArrowUp from the first item wraps to the last');
  globalThis.document.activeElement = items[2];
  press('ArrowDown');
  assert.deepEqual(focusedCounts(), [1, 1, 1], 'ArrowDown from the last item wraps to the first');
  assert.equal(press('Escape').prevented, false);
  assert.equal(press('Tab').prevented, false);
  assert.deepEqual(focusedCounts(), [1, 1, 1]);
});

test('cancelling Remove hands focus back to the Projects button', async t => {
  const h = setup(t);
  t.mock.method(globalThis, 'confirm', () => false);
  let focused = 0;
  h.button.focus = () => { focused++; };
  h.ui.open();
  const remove = h.buttons.get('[data-project-remove]');
  h.menu.contains = el => el === remove;
  globalThis.document.activeElement = remove;
  await remove.onclick();
  assert.equal(focused, 1, 'closing the menu around the confirm never leaves focus on the body');
  assert.equal(h.projects.list().length, 2);
  assert.equal(h.state().reloads, 0);
});

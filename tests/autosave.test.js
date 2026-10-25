import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, newDoc } from '../src/state.js';
import { createAutosave } from '../src/autosave.js';
import { conflictStorage, createRevisions } from '../src/revisions.js';

function setup() {
  const store = new Store(newDoc('Start'));
  const writes = [], timers = new Map();
  let id = 0, failures = 0, blocked = false;
  const autosave = createAutosave({ store,
    storage: { setItem(key, value) { if (blocked) throw new Error('full'); writes.push(JSON.parse(value)); } },
    schedule(fn) { timers.set(++id, fn); return id; }, cancel(id) { timers.delete(id); },
    onError() { failures++; },
  });
  return { store, writes, timers, autosave, block(value) { blocked = value; }, failures: () => failures };
}

test('selection does not save or postpone a document edit', () => {
  const { store, writes, timers, autosave } = setup();
  store.setSelection(['n']);
  assert.equal(timers.size, 0);
  store.apply(doc => { doc.title = 'Edited'; });
  const timer = [...timers.keys()][0];
  store.clearSelection();
  assert.deepEqual([...timers.keys()], [timer]);
  autosave.flush();
  assert.equal(writes[0].title, 'Edited');
  assert.equal(timers.size, 0);
  autosave.flush();
  assert.equal(writes.length, 1);
});

test('selection changes never reconstruct the root document for autosave', () => {
  const store = new Store(newDoc('Root'));
  let rootReads = 0;
  const autosave = createAutosave({ store, storage: { setItem() {} },
    getDoc: () => { rootReads++; return structuredClone(store.doc); },
    schedule: () => 1, cancel() {},
  });
  const initialReads = rootReads;
  store.setSelection(['n1']);
  store.toggleSelection('n2');
  store.clearSelection();
  assert.equal(rootReads, initialReads);
  store.apply(doc => { doc.title = 'Edited'; });
  assert.ok(rootReads > initialReads);
  autosave.flush();
});

test('unchanged property edits do not reconstruct the root document or postpone a save', () => {
  const store = new Store(newDoc('Start'));
  let rootReads = 0, scheduled = 0;
  const autosave = createAutosave({ store, storage: { setItem() {} },
    getDoc: () => { rootReads++; return structuredClone(store.doc); },
    schedule: () => ++scheduled, cancel() {},
  });
  store.apply(doc => { doc.title = 'Edited'; });
  const reads = rootReads;
  store.apply(doc => { doc.title = 'Edited'; });
  assert.equal(rootReads, reads);
  assert.equal(scheduled, 1);
  autosave.dispose();
});

test('lifecycle flush persists the latest edit without waiting for debounce', () => {
  const { store, writes, timers, autosave } = setup();
  store.apply(doc => { doc.title = 'First'; });
  store.apply(doc => { doc.title = 'Latest'; });
  autosave.flush();
  assert.equal(writes.at(-1).title, 'Latest');
  assert.equal(timers.size, 0);
});

test('failed saves retry, with one notification per failure streak', () => {
  const s = setup();
  s.block(true);
  s.store.apply(doc => { doc.title = 'Keep me'; });
  s.autosave.flush(); s.autosave.flush();
  assert.equal(s.failures(), 1);
  s.block(false); s.autosave.flush();
  assert.equal(s.writes.at(-1).title, 'Keep me');
  s.block(true); s.store.apply(doc => { doc.title = 'Next'; }); s.autosave.flush();
  assert.equal(s.failures(), 2);
});

test('flush tells callers whether leaving the current document is safe', () => {
  const s = setup();
  s.block(true);
  s.store.apply(doc => { doc.title = 'Unsaved work'; });
  assert.equal(s.autosave.flush(), false);
  s.block(false);
  assert.equal(s.autosave.flush(), true);
  assert.equal(s.autosave.flush(), true, 'an already saved document may be left');
  assert.equal(s.writes.at(-1).title, 'Unsaved work');
});

test('an unchanged board cannot be left after another tab replaces its only durable copy', () => {
  const store = new Store(newDoc('Local board'));
  const values = new Map([['schematica.autosave', JSON.stringify(store.doc)]]);
  const storage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (key.startsWith('schematica.revision.')) throw new Error('quota');
      values.set(key, value);
    },
    removeItem: key => values.delete(key),
  };
  const revisions = createRevisions(storage);
  const persistence = conflictStorage(storage, { getDoc: () => store.doc, revisions, onConflict() {} });
  const autosave = createAutosave({ store, storage: persistence });
  const remote = JSON.stringify(newDoc('Remote board'));
  values.set('schematica.autosave', remote);
  assert.equal(autosave.flush(), false, 'the unchanged fast path must still detect a replacement');
  assert.ok(persistence.pending());
  assert.equal(values.get('schematica.autosave'), remote);
  assert.equal(store.doc.title, 'Local board');
  persistence.resolve();
  assert.equal(autosave.flush(), true, 'an explicit keep-local decision permits saving');
  assert.equal(JSON.parse(values.get('schematica.autosave')).title, 'Local board');
});

test('an unchanged board reports unreadable storage instead of claiming success', () => {
  const store = new Store(newDoc('Local board'));
  const autosave = createAutosave({ store, storage: {
    getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); },
  } });
  assert.equal(autosave.flush(), false);
});

test('retiring autosave without a flush cancels pending writes and later lifecycle flushes', () => {
  const s = setup();
  s.store.apply(doc => { doc.title = 'Project to remove'; });
  s.autosave.dispose({ flush: false });
  s.autosave.flush();
  s.store.apply(doc => { doc.title = 'Late edit'; });
  assert.equal(s.writes.length, 0);
  assert.equal(s.timers.size, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, newDoc } from '../src/state.js';
import { createRevisions } from '../src/revisions.js';
import { serializeFile, deserialize, serialize } from '../src/serialize.js';
import { MAX_BOARD_BYTES } from '../src/board-limits.js';
import { hasWork, boardHasWork, unloadRisk, replaceBoard, configureReplace } from '../src/ui/board-guard.js';

function memory() { const map = new Map(); return { get length() { return map.size; }, key: i => [...map.keys()][i], getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }; }
const withWork = title => ({ ...newDoc(title), notes: [{ id: 'n1', x: 0, y: 0, text: 'keep me' }] });

function dom(t, { confirmAnswer = true } = {}) {
  const saved = { document: globalThis.document, confirm: globalThis.confirm, URL: globalThis.URL };
  const toast = { hidden: true, textContent: '', append(b) { this.button = b; } };
  const downloads = [];
  globalThis.document = {
    getElementById: () => toast,
    createElement: () => ({ addEventListener(type, fn) { this.onclick = fn; }, click() { downloads.push(this.download); } }),
  };
  globalThis.URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const asked = [];
  globalThis.confirm = message => { asked.push(message); return confirmAnswer; };
  t.after(() => { Object.assign(globalThis, saved); configureReplace({ revisions: null, getRootDoc: null }); });
  return { toast, downloads, asked };
}

test('hasWork counts journey, incident and blueprint, not just parts', () => {
  assert.equal(hasWork(newDoc()), false);
  assert.equal(hasWork({ ...newDoc(), journey: [{ id: 'j' }] }), true);
  assert.equal(hasWork({ ...newDoc(), incident: {} }), true);
  assert.equal(hasWork({ ...newDoc(), blueprint: {} }), true);
  assert.equal(hasWork(withWork('x')), true);
});

test('unloadRisk flags a failing save, an open conflict, blocked recovery and memory-only revisions', () => {
  assert.equal(unloadRisk({ autosave: 'saved' }), false);
  assert.equal(unloadRisk({ autosave: 'pending' }), false);
  assert.equal(unloadRisk({ autosave: 'error' }), true);
  assert.equal(unloadRisk({ autosave: 'saved', conflict: { doc: null } }), true);
  assert.equal(unloadRisk({ autosave: 'saved', blocked: true }), true);
  assert.equal(unloadRisk({ autosave: 'saved', pendingRevisions: true }), true);
});

test('replacing a board with work keeps a revision, tells the user, and Restore brings it back', async t => {
  const { toast } = dom(t);
  const store = new Store(withWork('Old'));
  const revisions = createRevisions(memory());
  configureReplace({ revisions, getRootDoc: () => store.doc });
  assert.equal(await replaceBoard(store, newDoc('New')), true);
  assert.equal(store.doc.title, 'New');
  assert.equal(revisions.list().filter(r => r.reason === 'before-replace').length, 1);
  assert.match(toast.textContent, /Previous board kept/);
  // Restore replaces the board with the one that was open before.
  toast.button.onclick();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(store.doc.title, 'Old');
  assert.equal(store.doc.notes.length, 1);
});

test('replacing an empty board asks nothing and keeps no revision', async t => {
  const { toast, asked } = dom(t);
  const store = new Store(newDoc('Empty'));
  const revisions = createRevisions(memory());
  configureReplace({ revisions, getRootDoc: () => store.doc });
  assert.equal(await replaceBoard(store, withWork('New'), { notice: 'Opened.' }), true);
  assert.equal(revisions.list().length, 0);
  assert.equal(asked.length, 0);
  assert.equal(toast.textContent, 'Opened.');
});

test('when the snapshot cannot be stored, declining the file download keeps the board', async t => {
  const { asked, downloads } = dom(t, { confirmAnswer: false });
  const store = new Store(withWork('Old'));
  const revisions = createRevisions({ length: 0, getItem: () => null, setItem() { throw new Error('full'); } });
  configureReplace({ revisions, getRootDoc: () => store.doc });
  assert.equal(await replaceBoard(store, newDoc('New')), false);
  assert.equal(store.doc.title, 'Old');
  assert.equal(asked.length, 1);
  assert.equal(downloads.length, 0);
});

test('when the snapshot cannot be stored, accepting downloads the old board and then replaces it', async t => {
  const { downloads } = dom(t, { confirmAnswer: true });
  const store = new Store(withWork('Old'));
  const revisions = createRevisions({ length: 0, getItem: () => null, setItem() { throw new Error('full'); } });
  configureReplace({ revisions, getRootDoc: () => store.doc });
  assert.equal(await replaceBoard(store, newDoc('New')), true);
  assert.deepEqual(downloads, ['Old.schematica.json']);
  assert.equal(store.doc.title, 'New');
});

test('an edit made while the snapshot was being kept cancels the replace', async t => {
  dom(t);
  const store = new Store(withWork('Old'));
  const revisions = createRevisions(memory());
  const slow = { ...revisions, flush: async () => { store.apply(d => { d.title = 'Edited meanwhile'; }); } };
  configureReplace({ revisions: slow, getRootDoc: () => store.doc });
  assert.equal(await replaceBoard(store, newDoc('New')), false);
  assert.equal(store.doc.title, 'Edited meanwhile');
});

test('Save writes a file Open accepts: compact when the readable form is over the limit', () => {
  const small = serializeFile(withWork('Small'));
  assert.equal(small.text, serialize(withWork('Small')));
  assert.equal(small.tooLarge, false);
  // Many short items: indentation and newlines dominate the pretty form.
  const notes = Array.from({ length: 250000 }, (_, i) => ({ id: 'n' + i, x: 0, y: 0, text: '' }));
  const doc = { ...newDoc('Dense'), notes };
  const pretty = new TextEncoder().encode(serialize(doc)).length;
  assert.ok(pretty > MAX_BOARD_BYTES, 'fixture must exceed the limit when pretty-printed');
  const file = serializeFile(doc);
  assert.equal(file.tooLarge, false);
  assert.ok(file.bytes <= MAX_BOARD_BYTES);
  assert.equal(deserialize(file.text).doc.notes.length, 250000);
});

test('a newer-schema warning says unknown fields are dropped on save', () => {
  const { warnings } = deserialize(JSON.stringify({ ...newDoc('F'), schema: 99, extra: 1 }));
  assert.match(warnings[0], /dropped when you save/);
});

test('boardHasWork looks at the whole board, not the empty subsystem being viewed', (t) => {
  t.after(() => configureReplace({ revisions: null, getRootDoc: null }));
  const store = new Store(newDoc('Subsystem'));
  configureReplace({ revisions: null, getRootDoc: () => withWork('Top level') });
  assert.equal(boardHasWork(store), true);
  configureReplace({ revisions: null, getRootDoc: null });
  assert.equal(boardHasWork(store), false);
});

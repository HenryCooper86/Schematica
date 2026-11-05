import test from 'node:test'; import assert from 'node:assert/strict';
import { createRevisions, conflictStorage, conflictKeyFor, REVISION_PREFIX } from '../src/revisions.js';
import { newDoc } from '../src/state.js';
function memory() { const map = new Map(); return { get length(){return map.size;}, key:i=>[...map.keys()][i], getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k) }; }
test('revisions survive another instance and retain the latest 30 snapshots', () => {
  const storage=memory(), a=createRevisions(storage); let last;
  for(let i=0;i<35;i++) last=a.save(newDoc('Board '+i),'Board '+i,'before-replace');
  const b=createRevisions(storage); assert.equal(b.list().length,30); assert.equal(b.restore(last.id).title,'Board 34');
});
test('a failed durable write retains the snapshot in memory and reports the failure', () => {
  let errors=0; const r=createRevisions({length:0,setItem(){throw new Error('full');},getItem(){return null;}},{onError:()=>errors++});
  const saved=r.save(newDoc('Keep'));assert.equal(errors,1);assert.equal(r.restore(saved.id).title,'Keep');
});

test('a just-saved database revision remains restorable while the durable list refreshes', async () => {
  const refreshStarted = Promise.withResolvers(), releaseRefresh = Promise.withResolvers();
  let entries = [], reads = 0;
  const database = {
    async read() {
      if (++reads === 1) return [];
      refreshStarted.resolve();
      return releaseRefresh.promise;
    },
    async write(saved) { entries = saved; },
  };
  const notifications = [];
  const revisions = createRevisions(null, { database, onChange: () => notifications.push(revisions.list()) });
  await revisions.ready;
  const saved = revisions.save(newDoc('Report baseline'));
  await refreshStarted.promise;
  try {
    assert.equal(revisions.restore(saved.id).title, 'Report baseline');
    assert.equal(revisions.list().find(entry => entry.id === saved.id).durable, false);
  } finally {
    releaseRefresh.resolve(entries);
  }
  await revisions.flush();
  assert.equal(revisions.restore(saved.id).title, 'Report baseline');
  assert.equal(revisions.list()[0].durable, true);
  assert.equal(notifications.at(-1)[0].durable, true);
});

test('a failed database refresh retains the pending revision until a successful retry', async () => {
  let entries = [], reads = 0, blocked = true;
  const database = {
    async read() {
      if (++reads === 1) return [];
      if (blocked) throw new Error('Refresh unavailable');
      return entries;
    },
    async write(saved) { entries = saved; },
  };
  const errors = [];
  const revisions = createRevisions(null, { database, onError: error => errors.push(error.message) });
  await revisions.ready;
  const saved = revisions.save(newDoc('Recoverable baseline'));
  await revisions.flush();
  assert.deepEqual(errors, ['Refresh unavailable']);
  assert.equal(revisions.restore(saved.id).title, 'Recoverable baseline');
  assert.equal(revisions.list()[0].durable, false);
  blocked = false;
  await revisions.retry();
  assert.equal(revisions.restore(saved.id).title, 'Recoverable baseline');
  assert.equal(revisions.list()[0].durable, true);
});

function transientStorage() {
  const storage = memory(), write = storage.setItem;
  storage.blocked = false;
  storage.setItem = (key, value) => {
    if (storage.blocked) throw new Error('quota');
    write(key, value);
  };
  return storage;
}

test('fallback retry persists the original memory-only revision for a fresh instance', async () => {
  const storage = transientStorage(), errors = [];
  let changes = 0;
  const revisions = createRevisions(storage, { onError: e => errors.push(e), onChange: () => changes++ });
  storage.blocked = true;
  const pending = revisions.save(newDoc('Recovery'), 'Before edit', 'automatic');
  const original = { ...pending };
  assert.equal(revisions.list()[0].durable, false);
  assert.equal(storage.length, 0);
  storage.blocked = false;
  await revisions.retry();
  const fresh = createRevisions(storage);
  assert.equal(fresh.restore(pending.id).title, 'Recovery');
  assert.deepEqual(fresh.list()[0], { ...original, durable: true });
  assert.equal(revisions.list()[0].durable, true);
  assert.equal(errors.length, 1);
  assert.equal(changes, 2);
  await revisions.retry();
  assert.equal(storage.length, 1);
  assert.equal(changes, 2);
});

test('failed fallback retry reports the error and retains pending and old durable revisions', async () => {
  const storage = transientStorage(), errors = [];
  const revisions = createRevisions(storage, { onError: e => errors.push(e.message) });
  const old = revisions.save(newDoc('Old'));
  const stored = storage.getItem(REVISION_PREFIX + old.id);
  storage.blocked = true;
  const pending = revisions.save(newDoc('Pending'));
  await revisions.retry();
  assert.deepEqual(errors, ['quota', 'quota']);
  assert.equal(storage.getItem(REVISION_PREFIX + old.id), stored);
  assert.equal(storage.length, 1);
  assert.equal(revisions.restore(old.id).title, 'Old');
  assert.equal(revisions.restore(pending.id).title, 'Pending');
  assert.equal(revisions.list().find(e => e.id === pending.id).durable, false);
});

test('fallback count rotation waits for durable writes and retains every pending snapshot', async () => {
  const storage = transientStorage(), revisions = createRevisions(storage);
  storage.blocked = true;
  const pending = Array.from({ length: 31 }, (_, i) => revisions.save(newDoc('Pending ' + i), 'Pending ' + i, 'before-replace'));
  assert.equal(revisions.list().length, 31);
  assert.equal(revisions.restore(pending[0].id).title, 'Pending 0');
  await revisions.retry();
  assert.equal(revisions.list().length, 31);
  assert.equal(storage.length, 0);
  storage.blocked = false;
  await revisions.retry();
  const fresh = createRevisions(storage);
  assert.equal(fresh.list().length, 30);
  assert.throws(() => fresh.restore(pending[0].id), /Revision not found/);
  assert.equal(fresh.restore(pending[30].id).title, 'Pending 30');
  assert.ok(revisions.list().every(e => e.durable));
});

test('fallback byte rotation keeps old durable data until a pending write succeeds', async () => {
  const storage = transientStorage(), revisions = createRevisions(storage);
  const large = title => ({ ...newDoc(title), notes: [{ id: 'note', x: 0, y: 0, text: 'x'.repeat(2 * 1024 * 1024) }] });
  const old = revisions.save(large('Old large board'));
  storage.blocked = true;
  const pending = revisions.save(large('New large board'));
  await revisions.retry();
  assert.ok(storage.getItem(REVISION_PREFIX + old.id));
  assert.equal(revisions.restore(pending.id).title, 'New large board');
  storage.blocked = false;
  await revisions.retry();
  const fresh = createRevisions(storage);
  assert.equal(fresh.list().length, 1);
  assert.equal(fresh.restore(pending.id).title, 'New large board');
  assert.equal(storage.getItem(REVISION_PREFIX + old.id), null);
});

test('fallback retry keeps a failed snapshot pending while persisting the other snapshots', async () => {
  const storage = transientStorage(), revisions = createRevisions(storage);
  storage.blocked = true;
  const pending = ['First', 'Middle', 'Last'].map(title => revisions.save(newDoc(title)));
  storage.blocked = false;
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === REVISION_PREFIX + pending[1].id) throw new Error('still blocked');
    write(key, value);
  };
  await revisions.retry();
  const fresh = createRevisions(storage);
  assert.deepEqual(fresh.list().map(e => fresh.restore(e.id).title), ['Last', 'First']);
  assert.equal(revisions.restore(pending[1].id).title, 'Middle');
  assert.equal(revisions.list().find(e => e.id === pending[1].id).durable, false);
  storage.setItem = write;
  await revisions.retry();
  assert.equal(createRevisions(storage).restore(pending[1].id).title, 'Middle');
});

test('fallback instances observe externally removed durable revisions', () => {
  const storage = memory(), first = createRevisions(storage);
  const removed = first.save(newDoc('Removed elsewhere'));
  storage.removeItem(REVISION_PREFIX + removed.id);
  assert.deepEqual(first.list(), []);
  assert.throws(() => first.restore(removed.id), /Revision not found/);
});

test('fallback instances observe another writer rotating durable revisions', () => {
  const storage = memory(), first = createRevisions(storage), other = createRevisions(storage);
  const oldest = first.save(newDoc('Rotated elsewhere'), 'x', 'before-replace');
  for (let i = 0; i < 30; i++) other.save(newDoc('Other ' + i), 'x', 'before-replace');
  assert.equal(first.list().length, 30);
  assert.throws(() => first.restore(oldest.id), /Revision not found/);
  assert.ok(first.list().every(e => e.durable));
});
test('another tab cannot be overwritten silently and both versions are recoverable', () => {
  const storage=memory();storage.setItem('schematica.autosave',JSON.stringify(newDoc('Original')));
  const revisions=createRevisions(storage);let conflict;
  const p=conflictStorage(storage,{getDoc:()=>newDoc('Mine'),revisions,onConflict:c=>conflict=c});
  storage.setItem('schematica.autosave',JSON.stringify(newDoc('Theirs')));
  assert.throws(()=>p.setItem('schematica.autosave',JSON.stringify(newDoc('Mine'))),/Another tab/);
  assert.equal(conflict.doc.title,'Theirs');assert.equal(revisions.list().length,2);
  assert.equal(JSON.parse(storage.getItem('schematica.autosave')).title,'Theirs');
  p.resolve();p.setItem('schematica.autosave',JSON.stringify(newDoc('Mine')));
  assert.equal(JSON.parse(storage.getItem('schematica.autosave')).title,'Mine');
});

test('resolving a conflict refuses a newer remote version and preserves it for review', () => {
  const storage = memory(), key = 'schematica.autosave';
  storage.setItem(key, JSON.stringify(newDoc('Original')));
  const revisions = createRevisions(storage);
  const p = conflictStorage(storage, { getDoc: () => newDoc('Mine'), revisions, onConflict() {} });
  storage.setItem(key, JSON.stringify(newDoc('First remote')));
  p.observe(storage.getItem(key));
  storage.setItem(key, JSON.stringify(newDoc('Newer remote')));
  assert.throws(() => p.resolve(), /Another tab/);
  assert.equal(p.pending().doc.title, 'Newer remote');
  assert.equal(JSON.parse(storage.getItem(key)).title, 'Newer remote');
  assert.ok(revisions.list().some(r => revisions.restore(r.id).title === 'Newer remote'));
  p.resolve();
  assert.equal(p.pending(), null);
});

test('a failed storage read while resolving retains the pending conflict', () => {
  const storage = memory(), key = 'schematica.autosave';
  const p = conflictStorage(storage, { getDoc: () => newDoc('Mine'), revisions: createRevisions(storage), onConflict() {} });
  storage.setItem(key, JSON.stringify(newDoc('Remote')));
  p.observe(storage.getItem(key));
  storage.getItem = () => { throw new Error('Storage blocked'); };
  assert.throws(() => p.resolve(), /Storage blocked/);
  assert.equal(p.pending()?.doc.title, 'Remote');
});

test('an unreadable remote autosave still preserves the local board as a conflict revision', () => {
  const storage = memory(), key = 'schematica.autosave';
  const revisions = createRevisions(storage);
  const persistence = conflictStorage(storage, {
    getDoc: () => newDoc('Local work'), revisions, onConflict() {},
  });
  storage.setItem(key, '{invalid JSON');
  assert.throws(() => persistence.setItem(key, JSON.stringify(newDoc('Local work'))), /Another tab/);
  assert.equal(persistence.pending().doc, null);
  assert.equal(storage.getItem(key), '{invalid JSON');
  const local = revisions.list().find(entry => entry.reason === 'conflict-local');
  assert.ok(local, 'the local version remains available in revision recovery');
  assert.equal(revisions.restore(local.id).title, 'Local work');
});

test('invalid revision identities and timestamps cannot break recovery or poison new snapshots', () => {
  const storage = memory(), text = JSON.stringify(newDoc('Corrupt metadata'));
  for (const [key, entry] of [
    ['numeric-id', { id: 42, at: 1 }],
    ['out-of-range', { id: 'out-of-range', at: 1e100 }],
    ['wrong-key', { id: 'another-id', at: 1 }],
  ]) storage.setItem(REVISION_PREFIX + key, JSON.stringify({ ...entry, text }));
  const revisions = createRevisions(storage);
  assert.deepEqual(revisions.list(), []);
  const saved = revisions.save(newDoc('Healthy revision'));
  assert.equal(revisions.restore(saved.id).title, 'Healthy revision');
  assert.equal(createRevisions(storage).list().length, 1);
  assert.ok(Number.isFinite(new Date(saved.at).getTime()));
});

test('database migration ignores malformed local revisions and retains valid recovery history', async () => {
  const storage = memory(), text = JSON.stringify(newDoc('Valid milestone'));
  storage.setItem(REVISION_PREFIX + 'valid', JSON.stringify({ id: 'valid', at: 1, text }));
  storage.setItem(REVISION_PREFIX + 'invalid', JSON.stringify({ id: 42, text }));
  const records = new Map(), errors = [];
  const database = {
    async read() { return [...records.values()]; },
    async write(entries) {
      for (const entry of entries) {
        if (typeof entry.id !== 'string' || !Number.isFinite(entry.at)) throw new Error('Invalid revision');
        records.set(entry.id, entry);
      }
    },
  };
  const revisions = createRevisions(storage, { database, onError: error => errors.push(error.message) });
  await revisions.ready;
  assert.deepEqual(errors, []);
  assert.equal(revisions.restore('valid').title, 'Valid milestone');
  assert.equal(storage.getItem(REVISION_PREFIX + 'valid'), null);
  assert.notEqual(storage.getItem(REVISION_PREFIX + 'invalid'), null);
  assert.deepEqual(revisions.list().map(entry => entry.id), ['valid']);
});

test('a revision at the maximum supported date cannot make the next saved revision disappear', () => {
  const storage = memory();
  storage.setItem(REVISION_PREFIX + 'future', JSON.stringify({ id: 'future', at: 8.64e15, text: JSON.stringify(newDoc('Far future')) }));
  const revisions = createRevisions(storage);
  const saved = revisions.save(newDoc('Latest work'));
  assert.equal(createRevisions(storage).restore(saved.id).title, 'Latest work');
  assert.ok(Number.isFinite(new Date(saved.at).getTime()));
});

test('a refused flush keeps a sidecar copy of the latest board as a conflict-local candidate until the conflict is resolved', () => {
  const storage = memory(), key = 'schematica.autosave';
  storage.setItem(key, JSON.stringify(newDoc('Original')));
  const revisions = createRevisions(storage, { conflictKey: conflictKeyFor(key) });
  let mine = newDoc('Mine');
  const p = conflictStorage(storage, { getDoc: () => mine, revisions, onConflict() {} });
  storage.setItem(key, JSON.stringify(newDoc('Theirs')));
  assert.throws(() => p.setItem(key, JSON.stringify(mine)), /Another tab/);
  // Edits after the conflict: every flush is refused, but the latest board is kept.
  mine = newDoc('Mine, edited after the conflict');
  assert.throws(() => p.setItem(key, JSON.stringify(mine)), /Another tab/);
  assert.equal(JSON.parse(storage.getItem(key)).title, 'Theirs', 'the other tab\'s board is untouched');
  const candidate = revisions.list().find(r => r.reason === 'conflict-local' && r.sidecar);
  assert.ok(candidate, 'the sidecar is listed as a revision candidate');
  assert.equal(candidate.durable, true);
  assert.equal(revisions.restore(candidate.id).title, 'Mine, edited after the conflict');
  // A fresh page (the tab closed without resolving) still finds it.
  assert.equal(createRevisions(storage, { conflictKey: conflictKeyFor(key) }).list().filter(r => r.sidecar).length, 1);
  assert.equal(revisions.list().filter(r => r.reason === 'conflict-local').length, 2, 'the snapshot taken at the conflict stays too');
  p.resolve();
  assert.equal(storage.getItem(conflictKeyFor(key)), null, 'resolution clears the sidecar');
  assert.ok(!revisions.list().some(r => r.sidecar));
  p.setItem(key, JSON.stringify(mine));
  assert.equal(JSON.parse(storage.getItem(key)).title, 'Mine, edited after the conflict');
});

test('purging a project removes its conflict sidecar and a corrupt sidecar is ignored', async () => {
  const storage = memory(), key = 'schematica.autosave.p2';
  storage.setItem(conflictKeyFor(key), '{not json');
  const revisions = createRevisions(storage, { project: 'p2', conflictKey: conflictKeyFor(key) });
  assert.deepEqual(revisions.list(), []);
  storage.setItem(conflictKeyFor(key), JSON.stringify({ at: 5, text: JSON.stringify(newDoc('Stranded')) }));
  assert.equal(revisions.list()[0].label, 'Stranded');
  assert.equal(revisions.list()[0].project, 'p2');
  await revisions.purge('p2');
  assert.equal(storage.getItem(conflictKeyFor(key)), null);
});

test('another tab that keeps editing during an open conflict does not flood the revision history', () => {
  const storage = memory(), key = 'schematica.autosave';
  storage.setItem(key, JSON.stringify(newDoc('Original')));
  const revisions = createRevisions(storage, { project: 'main', conflictKey: conflictKeyFor(key) });
  for (let i = 0; i < 10; i++) revisions.save(newDoc('Manual ' + i), 'Manual ' + i, 'manual');
  let conflicts = 0;
  const p = conflictStorage(storage, { getDoc: () => newDoc('Mine'), revisions, onConflict() { conflicts += 1; }, key });
  for (let i = 0; i < 20; i++) {
    const text = JSON.stringify(newDoc('Theirs ' + i));
    storage.setItem(key, text);
    p.observe(text);
  }
  const list = revisions.list();
  assert.equal(list.filter(r => r.reason === 'manual').length, 10, 'earlier history survives');
  assert.equal(list.filter(r => r.reason === 'conflict-local').length, 1, 'one local snapshot per conflict');
  assert.equal(list.filter(r => r.reason === 'conflict-remote').length, 1, 'one remote snapshot per conflict');
  assert.equal(conflicts, 1, 'the user is told once');
  assert.equal(p.pending().doc.title, 'Theirs 19', 'the pending conflict follows the newest remote board');
  p.resolve();
  assert.equal(p.pending(), null);
});

test('named revisions are exempt from count rotation but automatic ones still rotate', () => {
  const storage = memory(), r = createRevisions(storage);
  const named = r.save(newDoc('Release 1.0'), 'Release 1.0');
  for (let i = 0; i < 35; i++) r.save(newDoc('Auto ' + i), 'Auto ' + i, 'before-replace');
  for (let i = 0; i < 5; i++) r.save(newDoc('Named ' + i));
  const fresh = createRevisions(storage);
  assert.equal(fresh.list().filter(e => e.reason === 'before-replace').length, 30);
  assert.equal(fresh.list().filter(e => e.reason === 'manual').length, 6);
  assert.equal(fresh.restore(named.id).title, 'Release 1.0');
});

test('the byte budget drops automatic snapshots before named ones', () => {
  const storage = memory(), r = createRevisions(storage);
  const large = title => ({ ...newDoc(title), notes: [{ id: 'note', x: 0, y: 0, text: 'x'.repeat(1.2 * 1024 * 1024) }] });
  const named = r.save(large('Named large'), 'Named large');
  r.save(large('Auto large'), 'Auto large', 'before-replace');
  r.save(large('Auto newer'), 'Auto newer', 'before-replace');
  const titles = createRevisions(storage).list().map(e => e.label);
  assert.ok(titles.includes('Named large'));
  assert.ok(titles.includes('Auto newer'));
  assert.ok(!titles.includes('Auto large'));
});

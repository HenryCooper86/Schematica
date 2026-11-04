import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjects, REGISTRY_KEY, LEGACY_SLOT, slotFor } from '../src/projects.js';
import { createRevisions } from '../src/revisions.js';
import { newDoc } from '../src/state.js';

const memory = (seed = {}) => {
  const map = new Map(Object.entries(seed));
  return { get length() { return map.size; }, key: i => [...map.keys()][i] ?? null, getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k), map };
};
const clock = (start = 1_000_000) => { let t = start; const now = () => t; now.advance = ms => { t += ms; }; return now; };

test('first run adopts the existing single slot as the project "main" without moving it', () => {
  const storage = memory({ [LEGACY_SLOT]: JSON.stringify({ ...newDoc('Robot arm'), schema: 4 }) });
  const projects = createProjects(storage, { now: clock() });
  assert.equal(projects.activeId(), 'main');
  assert.equal(projects.key(), LEGACY_SLOT);
  assert.equal(projects.active().title, 'Robot arm');
  assert.ok(storage.getItem(REGISTRY_KEY), 'the registry is written');
  assert.equal(storage.getItem(LEGACY_SLOT).includes('Robot arm'), true, 'the slot is untouched');
});

test('projects have stable ids, their own slots and survive a re-read', () => {
  const storage = memory();
  const now = clock();
  const projects = createProjects(storage, { now, untitled: () => 'Untitled' });
  const second = projects.create('Second');
  assert.notEqual(second.id, 'main');
  assert.equal(projects.activeId(), second.id);
  assert.equal(projects.key(), `${LEGACY_SLOT}.${second.id}`);
  assert.equal(slotFor('main'), LEGACY_SLOT);
  const again = createProjects(storage, { now });
  assert.equal(again.activeId(), second.id);
  assert.deepEqual(again.list().map(p => p.title), ['Untitled', 'Second']);
  again.switchTo('main');
  assert.equal(createProjects(storage, { now }).activeId(), 'main');
});

test('a switch or create that cannot be written rolls back and reports', () => {
  const storage = memory();
  const projects = createProjects(storage, { now: clock() });
  const second = projects.create('Second');
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => projects.switchTo('main'), /could not be saved/);
  assert.equal(projects.activeId(), second.id);
  assert.throws(() => projects.create('Third'), /could not be saved/);
  assert.equal(projects.list().length, 2);
  assert.equal(projects.activeId(), second.id, 'failed creation must keep the open project');
});

test('refreshing the registry keeps each tab on its own project', () => {
  const storage = memory();
  const a = createProjects(storage);
  const b = createProjects(storage);
  const second = b.create('Second');
  a.reload();
  assert.equal(a.activeId(), 'main');
  assert.equal(a.key(), LEGACY_SLOT);
  assert.equal(b.activeId(), second.id);
  assert.equal(a.list().find(p => p.id === second.id).active, false);
});

test('metadata writes preserve other tabs additions, edits and deletions', () => {
  const storage = memory();
  const a = createProjects(storage);
  const b = createProjects(storage);
  const second = b.create('Second');
  a.touch(newDoc('Main edited'));
  let saved = JSON.parse(storage.getItem(REGISTRY_KEY));
  assert.equal(saved.projects.find(p => p.id === second.id)?.title, 'Second');
  b.touch(newDoc('Second edited'));
  a.markBackup(newDoc('Main edited'));
  saved = JSON.parse(storage.getItem(REGISTRY_KEY));
  assert.equal(saved.projects.find(p => p.id === second.id)?.title, 'Second edited');
  b.remove(second.id);
  a.touch(newDoc('Main edited again'));
  assert.deepEqual(JSON.parse(storage.getItem(REGISTRY_KEY)).projects.map(p => p.id), ['main']);
});

test('failed metadata writes do not claim a backup or suppress the next retry', () => {
  const storage = memory();
  const projects = createProjects(storage, { now: clock() });
  const setItem = storage.setItem;
  const doc = newDoc('Renamed');
  storage.setItem = () => { throw new Error('quota'); };
  assert.equal(projects.markBackup(doc), false);
  assert.equal(projects.backupState(doc), 'none');
  assert.equal(projects.touch(doc), false);
  storage.setItem = setItem;
  assert.equal(projects.touch(doc), true);
  assert.equal(createProjects(storage).active().title, 'Renamed');
});

test('file backup freshness includes saved views, reviews and report settings', () => {
  for (const edit of [
    doc => { doc.savedViews = [{ id: 'v1', title: 'Detail' }]; },
    doc => { doc.reviews = [{ id: 'r1', text: 'Review note' }]; },
    doc => { doc.engineering = { technicalReport: { title: 'New report' } }; },
  ]) {
    const projects = createProjects(memory());
    const doc = newDoc('Board');
    projects.markBackup(doc);
    edit(doc);
    assert.equal(projects.backupState(doc), 'stale');
  }
});

test('unreadable registry prevents stale writes and recovers when reads resume', () => {
  const storage = memory();
  const a = createProjects(storage);
  const b = createProjects(storage);
  b.create('Must survive');
  const original = storage.getItem(REGISTRY_KEY), getItem = storage.getItem;
  storage.getItem = () => { throw new Error('read blocked'); };
  assert.equal(a.touch(newDoc('Edited')), false);
  assert.equal(a.markBackup(newDoc('Edited')), false);
  assert.throws(() => a.create('Third'), /could not be (read|saved)/);
  assert.equal(storage.map.get(REGISTRY_KEY), original);
  storage.getItem = getItem;
  assert.equal(a.touch(newDoc('Edited')), true);
  assert.equal(a.list().length, 2);
});

test('a malformed registry is preserved instead of replaced with an empty project', () => {
  for (const raw of ['{}', '{"projects":[]}', '{"projects":[{"id":"lost","title":7}]}']) {
    const storage = memory({ [REGISTRY_KEY]: raw });
    const projects = createProjects(storage);
    assert.equal(storage.getItem(REGISTRY_KEY), raw);
    assert.equal(projects.touch(newDoc('Edited')), false);
    assert.equal(storage.getItem(REGISTRY_KEY), raw);
  }
});

test('inactive projects compare their file backup with the persisted board', () => {
  const storage = memory();
  const projects = createProjects(storage);
  const doc = newDoc('Main');
  projects.markBackup(doc);
  storage.setItem(LEGACY_SLOT, JSON.stringify(doc));
  projects.create('Second');
  const first = projects.list().find(p => p.id === 'main');
  assert.equal(projects.backupState(null, first), 'current');
  doc.title = 'Main edited';
  storage.setItem(LEGACY_SLOT, JSON.stringify(doc));
  assert.equal(projects.backupState(null, first), 'stale');
  storage.setItem(LEGACY_SLOT, 'unreadable');
  assert.equal(projects.backupState(null, first), 'stale');
});

test('removing a project deletes its slot, keeps the others and refuses the last one', () => {
  const storage = memory();
  const projects = createProjects(storage, { now: clock() });
  const second = projects.create('Second');
  storage.setItem(projects.key(), '{"schema":4,"title":"Second"}');
  assert.equal(projects.remove(second.id), 'main');
  assert.equal(storage.getItem(slotFor(second.id)), null);
  assert.equal(storage.getItem(LEGACY_SLOT), null, 'main never had a board; nothing else is touched');
  assert.throws(() => projects.remove('main'), /last project/);
});

test('the registry mirrors the open board title and knows whether a file backup is current', () => {
  const storage = memory();
  const now = clock();
  const projects = createProjects(storage, { now });
  const doc = newDoc('Sensor node');
  assert.equal(projects.backupState(doc), 'none');
  projects.touch(doc);
  assert.equal(projects.active().title, 'Sensor node');
  projects.markBackup(doc);
  assert.equal(projects.backupState(doc), 'current');
  doc.title = 'Sensor node v2';
  assert.equal(projects.backupState(doc), 'stale');
  now.advance(2000);
  projects.touch(doc);
  assert.equal(createProjects(storage, { now }).active().title, 'Sensor node v2');
});

test('reload merges projects another tab created and keeps a project that tab removed while it is open here', () => {
  const storage = memory();
  const now = clock();
  const a = createProjects(storage, { now });
  const b = createProjects(storage, { now });
  const fromB = b.create('From B');
  a.reload();
  assert.ok(a.list().some(p => p.id === fromB.id));
  a.switchTo(fromB.id);
  b.reload(); b.switchTo('main'); b.remove(fromB.id);
  a.reload();
  assert.equal(a.activeId(), fromB.id, 'the open project stays listed here until this tab leaves it');
});

test('revision histories are per project and rotate independently', async () => {
  const storage = memory();
  const main = createRevisions(storage, { project: 'main' });
  const other = createRevisions(storage, { project: 'p2' });
  main.save(newDoc('Main 1'));
  other.save(newDoc('Other 1'));
  other.save(newDoc('Other 2'));
  assert.deepEqual(main.list().map(r => r.label), ['Main 1']);
  assert.deepEqual(other.list().map(r => r.label), ['Other 2', 'Other 1']);
  assert.equal(createRevisions(storage).list().length, 3, 'no project filter lists every history');
  assert.equal(main.list()[0].project, 'main', 'new entries name their project explicitly');
  await other.purge('p2');
  assert.equal(other.list().length, 0);
  assert.equal(main.list().length, 1);
});

test('touch and markBackup preserve the startup default another tab set', () => {
  const storage = memory();
  const now = clock();
  const a = createProjects(storage, { now });
  const b = createProjects(storage, { now });
  const fromB = b.create('From B'); // storage's `active` is now fromB: the next page opens it
  assert.equal(JSON.parse(storage.getItem(REGISTRY_KEY)).active, fromB.id);
  now.advance(2000);
  a.touch(newDoc('Edited in A'));
  assert.equal(a.activeId(), 'main', 'this tab keeps its own project');
  assert.equal(JSON.parse(storage.getItem(REGISTRY_KEY)).active, fromB.id, 'touch does not clobber the startup default');
  assert.equal(createProjects(storage, { now }).active().title, 'From B');
  a.markBackup(newDoc('Edited in A'));
  assert.equal(JSON.parse(storage.getItem(REGISTRY_KEY)).active, fromB.id, 'markBackup does not either');
  assert.equal(JSON.parse(storage.getItem(REGISTRY_KEY)).projects.find(p => p.id === 'main').title, 'Edited in A');
});

test('one unreadable registry entry is set aside instead of hiding every project', () => {
  const storage = memory();
  const first = createProjects(storage);
  const made = first.create('Second board');
  const raw = JSON.parse(storage.getItem(REGISTRY_KEY));
  raw.projects.push({ id: 'broken entry!', title: null });
  storage.setItem(REGISTRY_KEY, JSON.stringify(raw));
  const next = createProjects(storage);
  assert.equal(next.activeId(), made.id, 'the active project still opens');
  assert.deepEqual(next.list().map(p => p.id), ['main', made.id]);
  assert.match(next.problem(), /1/, 'the page can say what it set aside');
  assert.equal(next.touch(newDoc('Renamed')), true);
  const written = JSON.parse(storage.getItem(REGISTRY_KEY));
  assert.ok(written.projects.some(p => p.id === 'broken entry!'), 'the unreadable entry is written back untouched');
  assert.equal(createProjects(memory()).problem(), '', 'a healthy registry reports nothing');
});

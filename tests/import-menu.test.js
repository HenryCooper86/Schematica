import test from 'node:test';
import assert from 'node:assert/strict';
import { initImport, SAMPLE_INCIDENT_LOG } from '../src/ui/import-menu.js';
import { parseIncidentLog, reconstructIncident } from '../src/incident-replay.js';
import { Store, newDoc } from '../src/state.js';
import { initI18n } from '../src/i18n.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(t, options = {}) {
  const elements = new Map(), readers = [], requests = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', files: [], dataset: {}, textContent: '', disabled: false, open: false,
      classList: { add() {}, remove() {} },
      handlers: new Map(),
      addEventListener(event, fn) { this.handlers.set(event, fn); },
      fire(event) { return this.handlers.get(event)?.({ preventDefault() {}, target: this }); },
      click() { return this.fire('click'); }, focus() {},
      showModal() { this.open = true; }, close() { this.open = false; }, setAttribute() {},
      querySelector: selector => element(selector.slice(1)),
    });
    return elements.get(id);
  };
  const replace = (name, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  };
  replace('document', { getElementById: element, dispatchEvent() {} });
  replace('confirm', () => true);
  replace('FileReader', class {
    constructor() { readers.push(this); }
    readAsText(file) { this.file = file; }
    complete(text) { this.result = text; this.onload(); }
  });
  replace('fetch', () => new Promise(resolve => requests.push(resolve)));
  t.mock.method(globalThis, 'setTimeout', () => 1);
  t.mock.method(globalThis, 'clearTimeout', () => {});
  initI18n({ storage: null });
  const store = new Store(newDoc('Original'));
  const importer = initImport({ store, ...options });
  const select = (name, filename) => {
    const input = element(name);
    input.files = [{ name: filename, size: 20 }];
    return input.fire('change');
  };
  const respond = () => requests.shift()(Response.json({ id: 'CVE-2021-44228', title: 'Record', description: 'Example', cwes: ['CWE-20'], cvss: { vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', score: 9.8 } }));
  return { element, readers, requests, store, importer, select, respond };
}

test('source replacement removes old engineering records and Undo restores the whole previous board', async t => {
  const h = setup(t);
  h.store.doc.engineering = { requirements: [{ id: 'REQ-old', text: 'Old system', targets: [] }], reviews: [{ status: 'approved' }] };
  const before = structuredClone(h.store.doc);
  h.importer.start('poc');
  h.element('import-poc-text').value = 'Example incident\n\n1. A sender contacts a service.';
  h.element('import-build').click();
  await tick();
  assert.notEqual(h.store.doc.title, before.title);
  assert.equal(h.store.doc.engineering, undefined, 'old requirements/reviews must not describe a different board');
  h.store.undo();
  assert.deepEqual(h.store.doc, before);
});

test('a slow source lookup cannot replace newer document edits', async t => {
  const h = setup(t);
  h.importer.start('cve');
  h.element('import-cve-id').value = 'CVE-2021-44228';
  h.element('import-build').click();
  assert.equal(h.requests.length, 1);
  h.store.apply(doc => { doc.title = 'Newer work'; });
  h.respond();
  await tick();
  assert.equal(h.store.doc.title, 'Newer work');
  assert.match(h.element('import-status').textContent, /changed/);
});

test('the latest write-up file choice wins even when an older read finishes last', async t => {
  const h = setup(t);
  h.importer.start('poc');
  const first = h.select('import-poc-file', 'old.txt');
  const second = h.select('import-poc-file', 'latest.txt');
  h.readers[1].complete('Latest write-up'); await second;
  h.readers[0].complete('Old write-up'); await first;
  assert.equal(h.element('import-poc-text').value, 'Latest write-up');
  assert.equal(h.element('import-status').textContent, 'Loaded latest.txt.');
});

test('a slow write-up file does not overwrite text typed while loading', async t => {
  const h = setup(t);
  h.importer.start('poc');
  const pending = h.select('import-poc-file', 'source.txt');
  h.element('import-poc-text').value = 'My edited source';
  h.element('import-poc-text').fire('input');
  h.readers[0].complete('File contents'); await pending;
  assert.equal(h.element('import-poc-text').value, 'My edited source');
});

test('reopening the source dialog invalidates a pending lookup', async t => {
  const h = setup(t);
  h.importer.start('cve');
  h.element('import-cve-id').value = 'CVE-2021-44228';
  h.element('import-build').click();
  h.importer.start('poc');
  h.respond(); await tick();
  assert.equal(h.store.doc.title, 'Original');
  assert.equal(h.element('import-dialog').open, true);
});

test('unsaved Engineering drafts may veto a source replacement', async t => {
  const h = setup(t, { confirmReplace: () => false });
  h.importer.start('poc');
  h.element('import-poc-text').value = 'Example incident\n\n1. A sender contacts a service.';
  h.element('import-build').click(); await tick();
  assert.equal(h.store.doc.title, 'Original');
  assert.equal(h.store.canUndo(), false);
});

test('a live drag prevents a source replacement from joining the drag undo batch', async t => {
  const h = setup(t);
  h.importer.start('poc');
  h.element('import-poc-text').value = 'Example incident\n\n1. A sender contacts a service.';
  h.store.beginBatch();
  h.element('import-build').click(); await tick();
  assert.equal(h.store.doc.title, 'Original');
  h.store.endBatch();
});

test('only the newest incident-log selection may replace the board', async t => {
  const h = setup(t);
  const log = incident => JSON.stringify({ incident, nodes: { sender: 'server', target: 'server' },
    actions: [{ ts: '2026-01-01T00:00:00Z', actor: 'sender', action: 'connects', target: 'target' }] });
  const first = h.select('import-log-input', 'old.json');
  const latest = h.select('import-log-input', 'latest.json');
  h.readers[0].complete(log('Old incident')); await first;
  assert.equal(h.store.doc.title, 'Original');
  h.readers[1].complete(log('Latest incident')); await latest;
  assert.equal(h.store.doc.title, 'Latest incident');
});

test('cancelled write-up reads cannot populate a reopened source dialog', async t => {
  const h = setup(t);
  h.importer.start('poc');
  const pending = h.select('import-poc-file', 'old.txt');
  h.element('import-cancel').click();
  h.importer.start('poc');
  h.readers[0].complete('Old source'); await pending;
  assert.equal(h.element('import-poc-text').value, '');
  assert.equal(h.element('import-status').textContent, '');
  assert.equal(h.element('import-build').disabled, false);
});

test('editing the requested source while a lookup runs requires a fresh Build', async t => {
  const h = setup(t);
  h.importer.start('cve');
  h.element('import-cve-id').value = 'CVE-2021-44228';
  h.element('import-build').click();
  h.element('import-cve-id').value = 'CVE-2026-12345';
  h.respond(); await tick();
  assert.equal(h.store.doc.title, 'Original');
  assert.match(h.element('import-status').textContent, /source changed/);
  assert.equal(h.element('import-build').disabled, false);
});

test('an incident log shows its format first; the picker opens only from Choose log file', t => {
  const h = setup(t);
  let picked = 0;
  h.element('import-log-input').click = () => { picked++; };
  h.importer.start('log');
  assert.equal(h.element('import-dialog').open, true, 'the dialog opens with the format note');
  assert.equal(h.element('import-dialog').dataset.mode, 'log');
  assert.equal(h.element('import-build').hidden, true, 'Build belongs to the CVE and write-up modes');
  assert.equal(picked, 0, 'no file picker before the user asks for one');
  h.element('import-log-choose').click();
  assert.equal(picked, 1);
  assert.equal(h.element('import-dialog').open, false, 'the dialog steps aside for the picker');
  h.importer.start('cve');
  assert.equal(h.element('import-build').hidden, false);
});

test('the downloadable sample log rebuilds a replayable incident', () => {
  initI18n({ storage: null });
  const result = reconstructIncident(parseIncidentLog(JSON.stringify(SAMPLE_INCIDENT_LOG)));
  assert.ok(result.timeline.length >= 3);
  assert.ok(result.doc.nodes.length >= 3);
  assert.ok(result.doc.incident?.events?.length, 'the rebuilt board carries a replay timeline');
});

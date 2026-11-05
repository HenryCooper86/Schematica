import test from 'node:test';
import assert from 'node:assert/strict';
import { compareBoards } from '../src/compare.js';
import { newDoc } from '../src/state.js';
import { initI18n, setLang } from '../src/i18n.js';

function fixture() {
  const d = newDoc(); d.nodes = [{id:'a',x:0,y:0,label:'A',fields:{rail:'3.3V',pn:'X'}},{id:'b',x:300,y:0,label:'B'}];
  d.wires = [{id:'w',bus:'i2c',from:{node:'a',port:'p'},to:{node:'b',port:'p'}}]; return d;
}
test('movement is separate from rewiring and configuration changes', () => {
  const before = fixture(), after = structuredClone(before);
  after.nodes[0].x = 100; after.nodes[0].fields.rail = '5V'; after.wires[0].to.port = 'q';
  const result = compareBoards(before, after);
  assert.deepEqual(result.counts,{added:0,removed:0,changed:1,rewired:1,moved:1});
  assert.deepEqual(result.changes.find(c=>c.type==='rewired').fields.map(f=>f.field),['to']);
  assert.equal(before.nodes[0].x,0);
});
test('object key order and collection order do not create false differences', () => {
  const a = fixture(), b = structuredClone(a); b.nodes.reverse(); b.nodes[1].fields={pn:'X',rail:'3.3V'};
  assert.equal(compareBoards(a,b).changes.length,0);
});
test('stable IDs preserve rename identity; unrelated IDs become added and removed items', () => {
  const a=fixture(),b=structuredClone(a); b.nodes[0].label='New'; b.nodes[1].id='c';
  const r=compareBoards(a,b); assert.equal(r.counts.changed,1); assert.equal(r.counts.added,1); assert.equal(r.counts.removed,1);
});
test('journey reordering is detected without treating node array order as a change', () => {
  const a=fixture(); a.journey=[{id:'j1',label:'A'},{id:'j2',label:'B'}]; const b=structuredClone(a); b.journey.reverse();
  assert.equal(compareBoards(a,b).changes[0].fields[0].field,'order');
});
test('the journey-order row is labelled in the interface language', () => {
  initI18n({ storage: null });
  const a=fixture(); a.journey=[{id:'j1',label:'A'},{id:'j2',label:'B'}]; const b=structuredClone(a); b.journey.reverse();
  assert.equal(compareBoards(a,b).changes[0].label,'Story');
  setLang('zh');
  try { assert.equal(compareBoards(a,b).changes[0].label,'导览'); } finally { setLang('en'); }
});
test('an edited incident timeline is a board-level change', () => {
  const a = fixture(); a.incident = { title: 'IR-1', phases: [{ name: 'recon' }], events: [{ ts: 1, last: 1, phase: 'recon', actor: 'x', target: 'a', action: 'scan', count: 1, nodes: ['a'], wires: [] }] };
  const b = structuredClone(a);
  assert.equal(compareBoards(a, b).changes.length, 0);
  b.incident.events[0].count = 2;
  const [change] = compareBoards(a, b).changes;
  assert.equal(change.collection, 'board');
  assert.equal(change.type, 'changed');
  assert.equal(change.fields[0].field, 'incident');
  delete b.incident;
  assert.equal(compareBoards(a, b).changes[0].fields[0].field, 'incident');
});

test('resizing a lane is a move and locking is not a design change for impact or evidence', async () => {
  const { impactAnalysis } = await import('../src/impact.js');
  const a = fixture(); a.zones = [{ id: 'z', x: 0, y: 0, w: 400, h: 300, label: 'Lanes', color: '#000', lanes: ['A', 'B'] }];
  const b = structuredClone(a); b.zones[0].laneSizes = [2, 1]; b.nodes[0].locked = true;
  const moved = compareBoards(a, b).changes.find((c) => c.id === 'z');
  assert.equal(moved.type, 'moved');
  assert.deepEqual(impactAnalysis(a, b).changed.map((c) => c.id), []);
});

test('a review exception fingerprint sees an endpoint declaration on a port named w', async () => {
  const { reviewFindings } = await import('../src/review.js');
  const node = (id, kind, extra = {}) => ({ id, kind, x: 0, y: 0, label: id, sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], ...extra });
  const board = (maxV) => ({ schema: 4, title: 'T', zones: [], notes: [], journey: [],
    nodes: [node('r', 'router', { interfacePorts: { w: { direction: 'bidirectional', voltageMinV: 0, voltageMaxV: maxV, protocols: ['1000BASE-T'], source: 'ds' } } }), node('s', 'switch', { x: 400 })],
    wires: [{ id: 'w1', bus: 'eth', from: { node: 'r', port: 'w' }, to: { node: 's', port: 'e' }, label: '', arrow: 'both', style: null, flow: null }] });
  const fp = (d) => reviewFindings(d).find((f) => f.rule === 'interface-unknown').fingerprint;
  assert.notEqual(fp(board(5)), fp(board(2.5)));
});

test('a change to requirements, decisions or reviews is labelled Review records', () => {
  const a = fixture(), b = structuredClone(a);
  b.engineering = { requirements: [{ id: 'REQ-1', text: 'New requirement', targets: [] }] };
  const row = compareBoards(a, b).changes.find((c) => c.collection === 'board' && c.fields?.[0]?.field === 'engineering');
  assert.equal(row?.label, 'Review records');
});

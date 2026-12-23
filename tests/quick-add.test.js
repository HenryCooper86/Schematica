import test from 'node:test';
import assert from 'node:assert/strict';
import { quickAddOptions, quickAdd } from '../src/quick-add.js';
import { Store, newDoc, addNode } from '../src/state.js';
import { nodePart } from '../src/rdk/profiles.js';
import { PARTS } from '../src/palette.js';
import { nodeRect, rectsIntersect } from '../src/geometry.js';

const start = (kind) => {
  const store = new Store(newDoc('Quick'));
  return { store, id: addNode(store, kind, 200, 200) };
};

test('a pin lists only parts with a pin of its bus, what it controls first', () => {
  const { store, id } = start('mcu');
  const rows = quickAddOptions(store.doc, { node: id, port: 'i2c' });
  assert.ok(rows.length);
  assert.ok(rows.every((r) => r.bus === 'i2c' && r.part.ports.some((p) => p.bus === 'i2c')));
  assert.notEqual(rows[0].part.category, 'compute');
  assert.deepEqual(quickAddOptions(store.doc, { node: id, port: 'nope' }), []);
  assert.deepEqual(quickAddOptions(store.doc, { node: 'gone' }), []);
});

test('a supply pin of a load offers supplies first, and a peripheral its controller', () => {
  const load = start('mcu');
  assert.equal(quickAddOptions(load.store.doc, { node: load.id, port: 'vcc' })[0].part.category, 'power');
  const sensor = start('temp');
  assert.equal(quickAddOptions(sensor.store.doc, { node: sensor.id, port: 'i2c' })[0].part.category, 'compute');
});

test('the search and a user template take part', () => {
  const { store, id } = start('mcu');
  const from = { node: id, port: 'i2c' };
  assert.ok(quickAddOptions(store.doc, from, { query: 'imu' }).some((r) => r.key === 'k:imu'));
  const templates = [{ id: 'lp1', name: 'Haptic driver', category: 'actuators', icon: { text: 'H' }, ports: [{ id: 'bus', name: 'I2C', side: 'left', bus: 'i2c' }], fields: [] }];
  const [row] = quickAddOptions(store.doc, from, { query: 'haptic', templates });
  assert.equal(row.key, 't:lp1');
  const added = quickAdd(store, from, row, { x: 600, y: 240 });
  const node = store.doc.nodes.find((n) => n.id === added);
  assert.equal(node.part.lib, 'lp1');
});

test('the part arrives wired, in one undo step, where the wire was let go', () => {
  const { store, id } = start('mcu');
  const from = { node: id, port: 'i2c' }, steps = store.undoStack.length;
  const [row] = quickAddOptions(store.doc, from, { query: 'imu' });
  const added = quickAdd(store, from, row, { x: 640, y: 240 });
  assert.equal(store.undoStack.length, steps + 1);
  const node = store.doc.nodes.find((n) => n.id === added), r = nodeRect(node);
  assert.ok(Math.abs(r.x - 640) <= 8 && r.y < 240 && r.y + r.h > 240);
  const [wire] = store.doc.wires;
  assert.deepEqual([wire.bus, wire.from], ['i2c', from]);
  assert.equal(nodePart(node).ports.find((p) => p.id === wire.to.port).bus, 'i2c');
  store.undo();
  assert.deepEqual([store.doc.nodes.length, store.doc.wires.length], [1, 0]);
});

test('from a part, repeated adds take free pins and never cover a card', () => {
  const { store, id } = start('mcu');
  for (let i = 0; i < 6; i++) quickAdd(store, { node: id }, quickAddOptions(store.doc, { node: id })[i]);
  assert.equal(store.doc.wires.length, 6);
  const rects = store.doc.nodes.map(nodeRect);
  rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(!rectsIntersect(a, b))));
});

test('every catalogue part with a pin offers something, and it can be added', () => {
  for (const kind of Object.keys(PARTS)) {
    const { store, id } = start(kind), rows = quickAddOptions(store.doc, { node: id });
    if (!PARTS[kind].ports.length) { assert.equal(rows.length, 0, kind); continue; }
    assert.ok(rows.length, kind);
    quickAdd(store, { node: id }, rows[0]);
    assert.equal(store.doc.wires.length, 1, kind);
  }
});
